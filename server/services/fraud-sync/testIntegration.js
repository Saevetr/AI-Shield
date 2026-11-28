const assert = require("node:assert/strict");
const sql = require("mssql");

const { connectDatabase } = require("./database");
const { mapGovernmentRecord } = require("./mapper");
const { planChanges } = require("./planner");
const { executePlan } = require("./syncService");

const {
  acquireImportLock,
  runRollbackTransaction
} = require("./transaction");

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

  try {
    console.log("===== Azure 隔離整合測試 =====");

    pool = await connectDatabase();

    console.log("PASS：Azure 連線成功");

    const transaction = new sql.Transaction(pool);

    const outcome = await runRollbackTransaction(
      transaction,

      async tx => {
        await acquireImportLock(tx);
        console.log("PASS：Application Lock 取得成功");
      },

      async tx => {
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

        console.log("PASS：建立隔離測試資料表");

        const oldRow = mapGovernmentRecord(
          record("update.example", "2026-09")
        );

        const seed = new sql.Request(tx);

        seed.input(
          "description",
          sql.NVarChar(sql.MAX),
          oldRow.description
        );

        seed.input(
          "source",
          sql.VarChar(255),
          oldRow.source
        );

        await seed.query(`
          INSERT INTO #FraudSyncTarget (
            fraud_type, fraud_value, description,
            reported_count, update_at, source,
            is_confirmed, blockable, created_at
          )
          VALUES
          (
            'URL', 'update.example', @description,
            5, '2026-09-01', @source,
            1, 0, '2026-09-01'
          ),
          (
            'URL', 'member.example', N'組員原有資料',
            3, '2026-09-01', 'MEMBER_DATA',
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
            record("update.example", "2026-10"),
            record("member.example", "2026-10")
          ],
          before.recordset
        );

        assert.equal(plan.inserts.length, 1);
        assert.equal(plan.updates.length, 1);
        assert.equal(plan.stats.skipped, 1);

        console.log("PASS：新增、更新及略過判斷");

        const result = await executePlan(tx, plan);

        assert.equal(result.inserted, 1);
        console.log("PASS：SQL INSERT 成功");

        assert.equal(result.updated, 1);
        console.log("PASS：SQL UPDATE 成功");

        const after = await new sql.Request(tx).query(`
          SELECT *
          FROM #FraudSyncTarget
          ORDER BY fraud_id;
        `);

        assert.equal(after.recordset.length, 3);

        const updated = after.recordset.find(
          row => row.fraud_value === "update.example"
        );

        assert.ok(
          updated.description.includes("公告年月：2026-10")
        );

        assert.equal(updated.fraud_id, 1);
        assert.equal(updated.reported_count, 5);
        assert.equal(updated.is_confirmed, true);

        assert.deepEqual(
          updated.created_at,
          before.recordset[0].created_at
        );

        console.log("PASS：更新內容正確且保留原有欄位");

        const member = after.recordset.find(
          row => row.fraud_value === "member.example"
        );

        assert.deepEqual(member, before.recordset[1]);

        console.log("PASS：組員原有資料未被修改");

        const inserted = after.recordset.find(
          row => row.fraud_value === "new.example"
        );

        assert.equal(inserted.reported_count, 0);
        assert.equal(inserted.is_confirmed, false);
        assert.equal(inserted.blockable, false);

        console.log("PASS：新增資料安全設定正確");

        return result;
      }
    );

    assert.equal(outcome.committed, false);
    assert.equal(outcome.rolledBack, true);

    console.log("PASS：統一交易回滾成功");

    console.log("\n測試結果：10/10 通過");
    console.log("未操作正式 fraud_database");
    console.log("未建立永久資料表");

    console.log(outcome);

  } finally {
    if (pool) {
      await pool.close();
      console.log("Azure 連線已關閉");
    }
  }
}

main().catch(error => {
  console.error("FAIL：", error);
  process.exitCode = 1;
});
