const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");

const database = require("../fraud-sync/database");

let connectionCount = 0;

let mockRows = [
  {
    fraud_id: 1,
    fraud_value: "bad.example"
  }
];

database.connectDatabase = async function () {
  connectionCount++;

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
  getCacheStatus,
  startAutoRefresh,
  stopAutoRefresh
} = require("./urlCache");

async function test() {
  console.log("===== 定時自動刷新測試 =====");

  await refreshUrlIndex();

  assert.equal(getCacheStatus().total, 1);

  console.log("PASS：初始索引建立成功");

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

  const before = await searchCachedUrls(
    "https://new.example"
  );

  assert.equal(before.length, 0);

  console.log("PASS：刷新前尚未取得新資料");

  startAutoRefresh(100);

  const deadline = Date.now() + 3000;

  while (
    getCacheStatus().total !== 2 &&
    Date.now() < deadline
  ) {
    await sleep(20);
  }

  const after = await searchCachedUrls(
    "https://new.example"
  );

  assert.equal(after.length, 1);
  assert.equal(getCacheStatus().total, 2);

  console.log("PASS：定時刷新後成功取得新資料");

  stopAutoRefresh();

  const stoppedCount = connectionCount;

  await sleep(350);

  assert.equal(connectionCount, stoppedCount);

  console.log("PASS：停止後不再自動刷新");

  console.log("\n測試結果：4/4 通過");
  console.log("本次測試使用模擬資料庫");
  console.log("未連接或修改 Azure");
}

test()
  .catch(error => {
    console.error("FAIL：", error.message);
    process.exitCode = 1;
  })
  .finally(stopAutoRefresh);
