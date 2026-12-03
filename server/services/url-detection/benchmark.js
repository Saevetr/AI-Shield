const { performance } = require("node:perf_hooks");

const {
  fetchFraudData
} = require("../fraud-sync/fetcher");

const {
  cleanFraudData
} = require("../fraud-sync/cleaner");

const {
  matchMessageUrls
} = require("./urlMatcher");

const {
  buildUrlIndex,
  searchUrlIndex
} = require("./urlIndex");

async function benchmark() {
  console.log("===== AI Shield 網址查詢效能測試 =====");

  const csv = await fetchFraudData();
  const { records } = cleanFraudData(csv);

  if (records.length === 0) {
    throw new Error("沒有可供測試的資料");
  }

  console.log("測試資料總筆數：", records.length);

  const beforeMemory = process.memoryUsage().heapUsed;

  const buildStart = performance.now();
  const index = buildUrlIndex(records);
  const buildTime = performance.now() - buildStart;

  const afterMemory = process.memoryUsage().heapUsed;

  console.log("\n===== 索引建立結果 =====");

  console.table({
    網域索引數量: index.domains.size,
    完整網址索引數量: index.fullUrls.size,
    無效資料: index.invalid,
    建立耗時_ms: buildTime.toFixed(3),
    Heap變化_MB:
      ((afterMemory - beforeMemory) / 1024 / 1024)
        .toFixed(2)
  });

  const first = records[0].fraud_value;
  const middle =
    records[Math.floor(records.length / 2)].fraud_value;
  const last = records.at(-1).fraud_value;

  const cases = [
    ["第一筆網域", `https://${first}`, 1],
    ["中間網域", `https://${middle}`, 1],
    ["最後一筆網域", `https://${last}`, 1],
    ["不存在的網域", "https://not-found.invalid", 0],
    ["相似網域", `https://${first}.invalid`, 0],
    ["完整訊息", `請點擊 https://${first}/login`, 1]
  ];

  const results = [];

  for (const [name, message, expected] of cases) {
    const rounds = 100;
    const warmup = 5;

    for (let i = 0; i < warmup; i++) {
      matchMessageUrls(message, records);
      searchUrlIndex(message, index);
    }

    const oldTimes = [];
    const newTimes = [];

    let oldMatches;
    let newMatches;

    function measureOld() {
      const start = performance.now();
      oldMatches = matchMessageUrls(message, records);
      oldTimes.push(performance.now() - start);
    }

    function measureNew() {
      const start = performance.now();
      newMatches = searchUrlIndex(message, index);
      newTimes.push(performance.now() - start);
    }

    for (let i = 0; i < rounds; i++) {
      if (i % 2 === 0) {
        measureOld();
        measureNew();
      } else {
        measureNew();
        measureOld();
      }
    }

    const mean = values =>
      values.reduce((sum, n) => sum + n, 0)
      / values.length;

    const median = values => {
      const sorted = [...values].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);

      return sorted.length % 2
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2;
    };

    const oldTime = mean(oldTimes);
    const newTime = mean(newTimes);

    const sameMatches =
      oldMatches.length === newMatches.length &&
      oldMatches.every(row => newMatches.includes(row));

    results.push({
      測試項目: name,
      逐筆比對_ms: oldTime.toFixed(3),
      索引比對平均_ms: newTime.toFixed(6),
      逐筆中位數_ms: median(oldTimes).toFixed(6),
      索引中位數_ms: median(newTimes).toFixed(6),
      加速倍率: (oldTime / newTime).toFixed(2),
      測試次數: rounds,
      命中筆數: newMatches.length,
      結果:
        sameMatches && newMatches.length === expected
          ? "PASS"
          : "FAIL"
    });
  }

  console.log("\n===== 效能比較 =====");
  console.table(results);

  const passed = results.filter(
    row => row.結果 === "PASS"
  ).length;

  console.log(`測試結果：${passed}/${results.length} 通過`);
  console.log("本次測試未連接或修改 Azure 資料庫");

  if (passed !== results.length) {
    process.exitCode = 1;
  }
}

benchmark().catch(error => {
  console.error("測試失敗：", error.message);
  process.exitCode = 1;
});
