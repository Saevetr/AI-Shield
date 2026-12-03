const assert = require("node:assert/strict");

const { fetchFraudData } = require("./fetcher");
const { cleanFraudData } = require("./cleaner");

const {
  connectDatabase,
  getExistingUrls
} = require("./database");

const { planChanges } = require("./planner");

async function main() {
  let pool;

  try {
    console.log("===== 政府資料匯入預演 =====");

    console.time("政府資料下載");
    const csv = await fetchFraudData();
    console.timeEnd("政府資料下載");

    console.time("資料清洗");
    const cleaned = cleanFraudData(csv);
    console.timeEnd("資料清洗");

    console.log("\n政府資料清洗結果：");
    console.table(cleaned.stats);

    if (!cleaned.records.length) {
      throw new Error("政府資料為空，停止匯入規劃");
    }

    pool = await connectDatabase();

    const existingRows = await getExistingUrls(pool);

    console.log(
      "Azure 原有網址筆數：",
      existingRows.length
    );

    if (!existingRows.length) {
      throw new Error("Azure 網址資料異常為空");
    }

    console.time("匯入規劃");

    const plan = planChanges(
      cleaned.records,
      existingRows
    );

    console.timeEnd("匯入規劃");

    console.log("\n===== 預計匯入結果 =====");
    console.table(plan.stats);

    assert.equal(
      plan.stats.inserted +
      plan.stats.updated +
      plan.stats.skipped,
      cleaned.records.length
    );

    console.log("\n預計新增資料範例：");
    console.log(
      JSON.stringify(
        plan.inserts.slice(0, 2),
        null,
        2
      )
    );

    console.log("\n===== 最終結果 =====");

    console.log(
      "預計新增：",
      plan.inserts.length
    );

    console.log(
      "預計更新：",
      plan.updates.length
    );

    console.log(
      "預計略過：",
      plan.stats.skipped
    );

    console.log(
      "預估匯入後網址筆數：",
      existingRows.length + plan.inserts.length
    );

    console.log("預計刪除：0 筆");
    console.log("實際寫入：0 筆");
    console.log("匯入規劃驗證：PASS");

  } finally {
    if (pool) {
      await pool.close();
      console.log("Azure 連線已關閉");
    }
  }
}

main().catch(error => {
  console.error("FAIL：", error.message);
  process.exitCode = 1;
});
