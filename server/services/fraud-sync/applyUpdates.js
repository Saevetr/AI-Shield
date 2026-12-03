const sql = require("mssql");

const { SOURCE_CODE } = require("./mapper");

const {
  validateUpdateRows,
  createUpdateBulkTable
} = require("./updateWriter");

async function applyUpdates(
  transaction,
  rows,
  target = "#FraudSyncTarget"
) {
  if (target !== "#FraudSyncTarget") {
    throw new Error("目前僅允許隔離暫存表測試");
  }

  if (!Array.isArray(rows)) {
    throw new Error("更新資料格式錯誤");
  }

  if (rows.length === 0) {
    return 0;
  }

  validateUpdateRows(rows);

  if (rows.length > 100) {
    throw new Error("目前測試上限為100筆");
  }

  await new sql.Request(transaction).batch(`
    CREATE TABLE #FraudSyncUpdate (
      fraud_id INT NOT NULL PRIMARY KEY,
      fraud_value VARCHAR(253) NOT NULL,
      previous_description NVARCHAR(MAX) NOT NULL,
      description NVARCHAR(MAX) NOT NULL
    );
  `);

  await new sql.Request(transaction).bulk(
    createUpdateBulkTable(rows)
  );

  const request = new sql.Request(transaction);

  request.input(
    "source",
    sql.VarChar(255),
    SOURCE_CODE
  );

  const result = await request.query(`
    UPDATE f
    SET
      f.description = s.description,
      f.update_at = GETDATE()
    FROM ${target} AS f
    INNER JOIN #FraudSyncUpdate AS s
      ON f.fraud_id = s.fraud_id
    WHERE f.source = @source
      AND UPPER(f.fraud_type) = 'URL'
      AND LOWER(LTRIM(RTRIM(f.fraud_value)))
          = s.fraud_value
      AND CONVERT(VARBINARY(MAX), f.description)
          = CONVERT(VARBINARY(MAX), s.previous_description);

    SELECT @@ROWCOUNT AS updated_count;
  `);

  const updated = result.recordset[0].updated_count;

  if (updated !== rows.length) {
    throw new Error(
      "資料可能已被修改，必須取消本次交易"
    );
  }

  return updated;
}

module.exports = {
  applyUpdates
};
