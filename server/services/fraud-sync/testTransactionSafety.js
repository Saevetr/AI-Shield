const assert = require("node:assert/strict");
const sql = require("mssql");

const { connectDatabase } = require("./database");

const {
  acquireImportLock,
  runRollbackTransaction
} = require("./transaction");

const { mapGovernmentRecord } = require("./mapper");
const { planChanges } = require("./planner");
const { executePlan } = require("./syncService");

function record(domain, month) {
  return {
    fraud_value: domain,
    category: "金融保險",
    announcement_month: month,
    legal_basis: "測試法律依據",
    applicant: "測試單位"
  };
}

async function main() {
  let pool;
  let tx1;
  let tx2;
  let active1 = false;
  let active2 = false;

  try {
    console.log("===== Azure 交易安全測試 =====");

    pool = await connectDatabase();

    console.log("PASS：Azure 連線成功");

    tx1 = new sql.Transaction(pool);
    tx2 = new sql.Transaction(pool);

    tx1.on("rollback", () => {
      active1 = false;
    });

    tx2.on("rollback", () => {
      active2 = false;
    });

    await tx1.begin();
    active1 = true;

    await acquireImportLock(tx1);

    console.log("PASS：第一個程序取得鎖定");

    await tx2.begin();
    active2 = true;

    console.time("第二個程序等待鎖定");

    await assert.rejects(
      acquireImportLock(tx2),
      /無法取得匯入鎖定/
    );

    console.timeEnd("第二個程序等待鎖定");

    console.log("PASS：阻止第二個程序同時匯入");

    await tx2.rollback();
    active2 = false;

    await tx1.rollback();
    active1 = false;

    console.log("PASS：第一個程序釋放鎖定");

    const tx3 = new sql.Transaction(pool);

    await runRollbackTransaction(
      tx3,
      acquireImportLock,
      async tx => {
        console.log("PASS：其他程序可重新取得鎖定");

        await new sql.Request(tx).batch(`
          CREATE TABLE #FraudSyncTarget (
            fraud_id INT IDENTITY(1,1) PRIMARY KEY,
            fraud_type VARCHAR(100),
            fraud_value NVARCHAR(MAX),
            description NVARCHAR(MAX),
            reported_count INT,
            update_at DATETIME,
            source VARCHAR(255),
            is_confirmed BIT,
            blockable BIT,
            created_at DATETIME
          );
        `);

        const old = mapGovernmentRecord(
          record("update.example", "2026-09")
        );

        const seed = new sql.Request(tx);

        seed.input(
          "description",
          sql.NVarChar(sql.MAX),
          old.description
        );

        seed.input(
          "source",
          sql.VarChar(255),
          old.source
        );

        await seed.query(`
          INSERT INTO #FraudSyncTarget (
            fraud_type, fraud_value, description,
            reported_count, update_at, source,
            is_confirmed, blockable, created_at
          )
          VALUES (
            'URL', 'update.example', @description,
            5, '2026-09-01', @source,
            1, 0, '2026-09-01'
          );
        `);

        const before = await new sql.Request(tx).query(`
          SELECT *
          FROM #FraudSyncTarget
          ORDER BY fraud_id;
        `);

        const plan = planChanges(
          [
            record("new.example", "2026-10"),
            record("update.example", "2026-10")
          ],
          before.recordset
        );

        await new sql.Request(tx).batch(`
          SAVE TRANSACTION BeforeImport;
        `);

        const result = await executePlan(tx, plan);

        assert.equal(result.inserted, 1);
        assert.equal(result.updated, 1);

        console.log("PASS：新增及更新實際執行成功");

        await new sql.Request(tx).batch(`
          ROLLBACK TRANSACTION BeforeImport;
        `);

        const restored = await new sql.Request(tx).query(`
          SELECT *
          FROM #FraudSyncTarget
          ORDER BY fraud_id;
        `);

        assert.deepEqual(
          restored.recordset,
          before.recordset
        );

        console.log("PASS：回滾後原有資料完整恢復");

        await new sql.Request(tx).batch(`
          SAVE TRANSACTION BeforeFailure;

          UPDATE #FraudSyncTarget
          SET description = N'模擬其他程序異動'
          WHERE fraud_value = 'update.example';
        `);

        await assert.rejects(
          executePlan(tx, plan),
          /資料可能已被修改/
        );

        console.log("PASS：偵測更新前資料異動");

        const partial = await new sql.Request(tx).query(`
          SELECT COUNT(*) AS total
          FROM #FraudSyncTarget
          WHERE fraud_value = 'new.example';
        `);

        assert.equal(partial.recordset[0].total, 1);

        console.log("PASS：確認失敗前已有新增操作");

        await new sql.Request(tx).batch(`
          ROLLBACK TRANSACTION BeforeFailure;
        `);

        const final = await new sql.Request(tx).query(`
          SELECT *
          FROM #FraudSyncTarget
          ORDER BY fraud_id;
        `);

        assert.deepEqual(
          final.recordset,
          before.recordset
        );

        console.log("PASS：失敗後新增及更新一起取消");

        return true;
      }
    );

    console.log("\n測試結果：10/10 通過");
    console.log("未操作正式 fraud_database");
    console.log("未建立永久資料表");

  } finally {
    try {
      if (active2) await tx2.rollback();
    } finally {
      try {
        if (active1) await tx1.rollback();
      } finally {
        if (pool) {
          await pool.close();
          console.log("Azure 連線已關閉");
        }
      }
    }
  }
}

main().catch(error => {
  console.error("FAIL：", error);
  process.exitCode = 1;
});
