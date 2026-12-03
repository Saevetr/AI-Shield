const sql = require("mssql");

const { SOURCE_CODE } = require("./mapper");

const {
  validateInsertRows,
  createBulkTable
} = require("./writer");

async function applyInserts(
  transaction,
  rows,
  target = "#FraudSyncTarget"
) {
  if (target !== "#FraudSyncTarget") {
    throw new Error("目前僅允許隔離暫存表測試");
  }

  if (!Array.isArray(rows)) {
    throw new Error("新增資料格式錯誤");
  }

  if (rows.length === 0) {
    return 0;
  }

  validateInsertRows(rows);

  if (rows.length > 100) {
    throw new Error("目前測試上限為100筆");
  }

  await new sql.Request(transaction).batch(`
    CREATE TABLE #FraudSyncStage (
      fraud_value VARCHAR(253) NOT NULL PRIMARY KEY,
      description NVARCHAR(MAX) NOT NULL
    );
  `);

  await new sql.Request(transaction).bulk(
    createBulkTable(rows)
  );

  const request = new sql.Request(transaction);

  request.input(
    "source",
    sql.VarChar(255),
    SOURCE_CODE
  );

  const result = await request.query(`
    INSERT INTO ${target} (
      fraud_type,
      fraud_value,
      description,
      reported_count,
      update_at,
      source,
      is_confirmed,
      blockable,
      created_at
    )
    SELECT
      'URL',
      s.fraud_value,
      s.description,
      0,
      GETDATE(),
      @source,
      0,
      0,
      GETDATE()
    FROM #FraudSyncStage AS s
    WHERE NOT EXISTS (
      SELECT 1
      FROM ${target} AS f
        WITH (UPDLOCK, HOLDLOCK)
      WHERE UPPER(f.fraud_type) = 'URL'
        AND LOWER(LTRIM(RTRIM(f.fraud_value)))
            = s.fraud_value
    );

    SELECT @@ROWCOUNT AS inserted_count;
  `);

  const inserted =
    result.recordset[0].inserted_count;

  if (inserted !== rows.length) {
    throw new Error(
      "資料庫內容已異動，必須取消本次交易"
    );
  }

  return inserted;
}

module.exports = {
  applyInserts
};
