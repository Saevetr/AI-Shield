const assert = require("node:assert/strict");
const sql = require("mssql");

const {
  connectDatabase
} = require("./database");

const {
  mapGovernmentRecord
} = require("./mapper");

const {
  createBulkTable
} = require("./writer");

async function main() {
  let pool;
  let transaction;
  let active = false;

  try {
    console.log("===== Azure 批次寫入回滾測試 =====");

    pool = await connectDatabase();

    console.log("PASS：Azure 連線成功");

    transaction = new sql.Transaction(pool);

    transaction.on("rollback", () => {
      active = false;
    });

    await transaction.begin();

    active = true;

    await new sql.Request(transaction).batch(`
      CREATE TABLE #FraudSyncStage (
        fraud_value VARCHAR(253) NOT NULL PRIMARY KEY,
        description NVARCHAR(MAX) NOT NULL
      );
    `);

    const stageCheck = await new sql.Request(
      transaction
    ).query(`
      SELECT OBJECT_ID(
        'tempdb..#FraudSyncStage'
      ) AS stage_id;
    `);

    if (!stageCheck.recordset[0]?.stage_id) {
      throw new Error("暫存表未保留，停止批次寫入");
    }

    console.log("PASS：暫存表存在確認");


    console.log("PASS：建立暫存表成功");

    const rows = Array.from(
      { length: 100 },
      (_, i) => mapGovernmentRecord({
        fraud_value: `test-${i}.example`,
        category: "金融保險",
        announcement_month: "2026-10",
        legal_basis: "測試法律依據",
        applicant: "測試單位"
      })
    );

    console.time("批次寫入100筆");

    await new sql.Request(transaction).bulk(
      createBulkTable(rows)
    );

    console.timeEnd("批次寫入100筆");

    const result = await new sql.Request(
      transaction
    ).query(`
      SELECT fraud_value, description
      FROM #FraudSyncStage;
    `);

    assert.equal(result.recordset.length, 100);

    console.log("PASS：批次寫入100筆成功");

    assert.equal(
      new Set(
        result.recordset.map(
          row => row.fraud_value
        )
      ).size,
      100
    );

    console.log("PASS：沒有重複網域");

    const expected = new Map(
      rows.map(row => [
        row.fraud_value,
        row.description
      ])
    );

    assert.ok(
      result.recordset.every(row =>
        expected.get(row.fraud_value) ===
        row.description
      )
    );

    console.log("PASS：中文資料完整保留");

    await transaction.rollback();

    active = false;

    console.log("PASS：交易回滾成功");

    console.log("\n測試結果：6/6 通過");
    console.log("未寫入正式 fraud_database");
    console.log("未建立永久資料表");

  } finally {
    if (active && transaction) {
      await transaction.rollback();
    }

    if (pool) {
      await pool.close();
      console.log("Azure 連線已關閉");
    }
  }
}

main().catch(error => {
  console.error("===== 完整錯誤資訊 =====");
  console.error("錯誤名稱：", error.name);
  console.error("錯誤訊息：", error.message);
  console.error("錯誤代碼：", error.code);
  console.error("SQL 錯誤編號：", error.number);
  console.error("原始錯誤：", error.originalError);
  console.error("前置錯誤：", error.precedingErrors);
  console.dir(error, { depth: 5 });
  console.error("Stack：", error.stack);
  process.exitCode = 1;
});
