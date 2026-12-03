const assert = require("node:assert/strict");

const database = require("../fraud-sync/database");

let mode = "normal";
let connectionCount = 0;

let mockRows = [
  {
    fraud_id: 1,
    fraud_value: "bad.example"
  }
];

database.connectDatabase = async function () {
  connectionCount++;

  if (mode === "offline") {
    throw new Error("模擬 Azure 連線失敗");
  }

  return {
    close: async () => {}
  };
};

database.getExistingUrls = async function () {
  if (mode === "empty") return [];

  return mockRows;
};

const {
  refreshUrlIndex,
  searchCachedUrls,
  getCacheStatus
} = require("./urlCache");

async function test() {
  let passed = 0;

  console.log("===== 索引異常處理測試 =====");

  // 1. 首次連線失敗
  mode = "offline";

  await assert.rejects(refreshUrlIndex());
  assert.equal(getCacheStatus().ready, false);

  console.log("PASS：首次連線失敗正確回報");
  passed++;

  // 2. 正常初始化
  mode = "normal";

  await refreshUrlIndex();

  assert.equal(getCacheStatus().ready, true);

  const originalTime =
    getCacheStatus().lastUpdatedAt;

  console.log("PASS：正常初始化");
  passed++;

  // 3. 更新失敗保留舊索引
  mode = "offline";

  await assert.rejects(refreshUrlIndex());

  assert.equal(getCacheStatus().ready, true);

  assert.equal(
    getCacheStatus().lastUpdatedAt,
    originalTime
  );

  const oldMatches = await searchCachedUrls(
    "https://bad.example/login"
  );

  assert.equal(oldMatches.length, 1);

  console.log("PASS：連線失敗仍可查詢舊資料");
  passed++;

  // 4. 空資料不覆蓋舊索引
  mode = "empty";

  await assert.rejects(refreshUrlIndex());

  assert.equal(getCacheStatus().total, 1);

  console.log("PASS：空資料不覆蓋既有索引");
  passed++;

  // 5. 模擬資料庫恢復及新增資料
  mode = "normal";

  mockRows = [
    {
      fraud_id: 1,
      fraud_value: "bad.example"
    },
    {
      fraud_id: 2,
      fraud_value: "new.example"
    }
  ];

  await refreshUrlIndex();

  const newMatches = await searchCachedUrls(
    "https://new.example"
  );

  assert.equal(newMatches.length, 1);
  assert.equal(getCacheStatus().total, 2);
  assert.equal(getCacheStatus().lastError, null);

  console.log("PASS：恢復連線後成功更新");
  passed++;

  // 6. 同時發出十次刷新要求
  const before = connectionCount;

  await Promise.all(
    Array.from(
      { length: 10 },
      () => refreshUrlIndex()
    )
  );

  assert.equal(connectionCount - before, 1);

  console.log("PASS：並行刷新只建立一次連線");
  passed++;


  // 7. 建立100筆基準資料
  mockRows = Array.from(
    { length: 100 },
    (_, i) => ({
      fraud_id: i + 1,
      fraud_value: `test${i + 1}.example`
    })
  );

  const baselineRows = [...mockRows];

  await refreshUrlIndex();

  assert.equal(getCacheStatus().total, 100);

  console.log("PASS：100筆基準索引建立成功");
  passed++;

  const baselineTime = getCacheStatus().lastUpdatedAt;

  // 8. 資料量減少超過10%
  mockRows = baselineRows.slice(0, 89);

  await assert.rejects(
    refreshUrlIndex(),
    /網址資料量異常/
  );

  assert.equal(getCacheStatus().total, 100);
  assert.equal(
    getCacheStatus().lastUpdatedAt,
    baselineTime
  );

  assert.equal(
    (await searchCachedUrls(
      "https://test100.example"
    )).length,
    1
  );

  console.log("PASS：資料減少11%時拒絕更新");
  passed++;

  // 9. 總筆數不變，但有效資料減少
  mockRows = baselineRows.map(
    (row, i) => i < 20
      ? { ...row, fraud_value: "" }
      : row
  );

  await assert.rejects(
    refreshUrlIndex(),
    /網址資料量異常/
  );

  assert.equal(getCacheStatus().total, 100);
  assert.equal(getCacheStatus().invalid, 0);

  console.log("PASS：有效資料異常減少時拒絕更新");
  passed++;

  // 10. 剛好保留90%資料
  mockRows = baselineRows.slice(0, 90);

  await refreshUrlIndex();

  assert.equal(getCacheStatus().total, 90);
  assert.equal(getCacheStatus().lastError, null);

  assert.equal(
    (await searchCachedUrls(
      "https://test100.example"
    )).length,
    0
  );

  console.log("PASS：資料剛好減少10%時允許更新");
  passed++;

  console.log(`\n測試結果：${passed}/10 通過`);
  console.log("本次測試使用模擬資料庫");
  console.log("未連接或修改 Azure");
}

test().catch(error => {
  console.error("FAIL：", error.message);
  process.exitCode = 1;
});
