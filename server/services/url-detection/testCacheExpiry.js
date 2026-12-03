const assert = require("node:assert/strict");
const database = require("../fraud-sync/database");

let now = Date.now();
let offline = false;
let connectionCount = 0;

const RealDate = global.Date;

global.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }

  static now() {
    return now;
  }
};

let mockRows = [
  {
    fraud_id: 1,
    fraud_value: "bad.example"
  }
];

database.connectDatabase = async function () {
  connectionCount++;

  if (offline) {
    throw new Error("模擬 Azure 暫時無法連線");
  }

  return {
    close: async () => {}
  };
};

database.getExistingUrls = async function () {
  return mockRows;
};

const {
  refreshUrlIndex,
  searchCachedUrls,
  getCacheStatus
} = require("./urlCache");

async function test() {
  let passed = 0;

  console.log("===== 索引過期保護測試 =====");

  // 1. 初始索引
  await refreshUrlIndex();

  assert.equal(getCacheStatus().ready, true);
  assert.equal(getCacheStatus().stale, false);
  assert.equal(getCacheStatus().usable, true);

  console.log("PASS：初始索引狀態正常");
  passed++;

  // 2. 30 分鐘內不重複連線
  const initialCount = connectionCount;

  now += 29 * 60 * 1000;

  await searchCachedUrls("https://bad.example");

  assert.equal(connectionCount, initialCount);

  console.log("PASS：30 分鐘內直接使用索引");
  passed++;

  // 3. 超過 30 分鐘自動刷新
  now += 2 * 60 * 1000;

  mockRows = [
    ...mockRows,
    {
      fraud_id: 2,
      fraud_value: "new.example"
    }
  ];

  const newMatches = await searchCachedUrls(
    "https://new.example"
  );

  assert.equal(newMatches.length, 1);
  assert.equal(connectionCount, initialCount + 1);
  assert.equal(getCacheStatus().stale, false);

  console.log("PASS：過期後自動刷新");
  passed++;

  // 4. 刷新失敗保留舊索引
  offline = true;
  now += 31 * 60 * 1000;

  const oldMatches = await searchCachedUrls(
    "https://bad.example"
  );

  assert.equal(oldMatches.length, 1);
  assert.equal(getCacheStatus().stale, true);
  assert.equal(getCacheStatus().usable, true);
  assert.ok(getCacheStatus().lastError);

  console.log("PASS：更新失敗保留舊索引");
  passed++;

  // 5. 60 秒內避免重複連線
  const failedCount = connectionCount;

  await searchCachedUrls("https://bad.example");

  assert.equal(connectionCount, failedCount);

  console.log("PASS：60 秒內不重複重試");
  passed++;

  // 6. 60 秒後允許重試
  now += 61 * 1000;

  await searchCachedUrls("https://bad.example");

  assert.equal(connectionCount, failedCount + 1);

  console.log("PASS：60 秒後允許重新連線");
  passed++;

  // 7. 超過 24 小時拒絕使用舊索引
  now += 24 * 60 * 60 * 1000;

  await assert.rejects(
    searchCachedUrls("https://bad.example"),
    /網址索引暫時無法使用/
  );

  assert.equal(getCacheStatus().usable, false);

  console.log("PASS：超過 24 小時拒絕過期查詢");
  passed++;

  // 8. 恢復連線後重新建立索引
  offline = false;
  now += 61 * 1000;

  const recovered = await searchCachedUrls(
    "https://new.example"
  );

  assert.equal(recovered.length, 1);
  assert.equal(getCacheStatus().usable, true);
  assert.equal(getCacheStatus().stale, false);
  assert.equal(getCacheStatus().lastError, null);

  console.log("PASS：資料庫恢復後正常查詢");
  passed++;

  console.log(`\n測試結果：${passed}/8 通過`);
  console.log("本次使用模擬時間及模擬資料庫");
  console.log("未連接或修改 Azure");
}

test()
  .catch(error => {
    console.error("FAIL：", error.message);
    process.exitCode = 1;
  })
  .finally(() => {
    global.Date = RealDate;
  });
