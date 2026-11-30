const path = require("node:path");
const assert = require("node:assert/strict");

require("dotenv").config({
  path: path.join(__dirname, "../../.env"),
  quiet: true
});

const sql = require("mssql");

const {
  analyzeReports
} = require("./reportAnalyzer");

const config = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server:
    process.env.DB_SERVER ||
    process.env.DB_HOST,
  database:
    process.env.DB_NAME ||
    process.env.DB_DATABASE ||
    process.env.DATABASE,
  port: Number(process.env.DB_PORT || 1433),
  options: {
    encrypt: true,
    trustServerCertificate: false
  },
  connectionTimeout: 30000,
  requestTimeout: 60000
};

async function runAnalysis() {
  const started = Date.now();
  const pool = new sql.ConnectionPool(config);

  try {
    await pool.connect();

    const reports = await pool.request().query(`
      SELECT
        report_id,
        user_id,
        report_content
      FROM dbo.[report]
    `);

    const fraud = await pool.request().query(`
      SELECT
        fraud_type,
        fraud_value,
        is_confirmed
      FROM dbo.fraud_database
      WHERE fraud_type IN (
        'PHONE',
        'LINE',
        'LINE_ID'
      )
    `);

    const result = analyzeReports(
      reports.recordset,
      fraud.recordset
    );

    const s = result.stats;

    assert.equal(
      s.validReports + s.invalidReports,
      s.totalReports
    );

    assert.equal(
      s.uniqueReports + s.duplicateReports,
      s.validReports
    );

    assert.equal(
      s.databaseMatches + s.unmatchedTargets,
      s.uniqueTargets
    );

    assert.equal(
      s.uniqueTargets,
      result.candidates.length
    );

    assert.ok(
      result.candidates.every(
        row =>
          row.autoConfirm === false &&
          row.autoBlock === false &&
          row.reviewStatus === "PENDING_REVIEW"
      )
    );

    const byType = {};

    for (const type of ["PHONE", "LINE"]) {
      const rows = result.candidates.filter(
        row => row.type === type
      );

      byType[type] = {
        targets: rows.length,
        databaseMatches: rows.filter(
          row => row.databaseMatched
        ).length,
        confirmedMatches: rows.filter(
          row => row.databaseConfirmed
        ).length,
        unmatchedTargets: rows.filter(
          row => !row.databaseMatched
        ).length,
        multipleUserIds: rows.filter(
          row => row.distinctUserIds >= 2
        ).length
      };
    }

    return {
      success: true,
      mode: "READ_ONLY",
      databaseRecords: fraud.recordset.length,
      ...s,
      byType,
      actualInserts: 0,
      actualUpdates: 0,
      actualDeletes: 0,
      durationMs: Date.now() - started
    };

  } finally {
    await pool.close();
  }
}

if (require.main === module) {
  runAnalysis()
    .then(result => {
      console.log("===== 正式資料分析結果 =====");

      const { byType, ...summary } = result;

      console.table(summary);

      console.log("===== 電話及LINE分類統計 =====");

      console.table(byType);

      console.log("PASS：正式資料分析完成");
      console.log("PASS：未修改正式資料庫");
      console.log("PASS：未輸出使用者個資");
    })
    .catch(error => {
      console.error(
        "FAIL：",
        error.code || error.name
      );

      process.exitCode = 1;
    });
}

module.exports = { runAnalysis };
