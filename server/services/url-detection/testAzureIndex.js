const { performance } = require("node:perf_hooks");

const {
  connectDatabase,
  getExistingUrls
} = require("../fraud-sync/database");

const {
  buildUrlIndex,
  searchUrlIndex
} = require("./urlIndex");

const {
  classifyStoredUrl
} = require("./urlMatcher");

async function testAzureIndex() {
  let pool;

  try {
    console.log("===== Azure 網址索引測試 =====");

    const connectStart = performance.now();

    pool = await connectDatabase();

    console.log("Azure 連線成功");

    console.log(
      "連線耗時_ms：",
      (performance.now() - connectStart).toFixed(3)
    );

    const queryStart = performance.now();

    const rows = await getExistingUrls(pool);

    const queryTime = performance.now() - queryStart;

    const buildStart = performance.now();

    const index = buildUrlIndex(rows);

    const buildTime = performance.now() - buildStart;

    console.table({
      Azure原始網址筆數: rows.length,
      網域索引數量: index.domains.size,
      完整網址索引數量: index.fullUrls.size,
      無法解析筆數: index.invalid,
      Azure查詢耗時_ms: queryTime.toFixed(3),
      索引建立耗時_ms: buildTime.toFixed(3)
    });

    const domain = [...index.domains.keys()][0];
    const fullUrl = [...index.fullUrls.keys()][0];

    const cases = [];

    if (domain) {
      cases.push({
        name: "原有網域",
        input: `https://${domain}`,
        expected: true
      });
    }

    if (fullUrl) {
      cases.push({
        name: "原有完整網址",
        input: fullUrl,
        expected: true
      });
    }

    cases.push({
      name: "不存在的網域",
      input: "https://test-not-found.invalid",
      expected: false
    });

    cases.push({
      name: "一般日常訊息",
      input: "今天晚上一起吃飯嗎？",
      expected: false
    });

    const results = cases.map(item => {
      const start = performance.now();

      const matches = searchUrlIndex(
        item.input,
        index
      );

      const elapsed = performance.now() - start;

      const actual = matches.length > 0;

      return {
        測試項目: item.name,
        預期命中: item.expected,
        實際命中: actual,
        命中筆數: matches.length,
        查詢耗時_ms: elapsed.toFixed(6),
        結果: actual === item.expected
          ? "PASS"
          : "FAIL"
      };
    });

    console.log("\n===== 查詢測試 =====");

    console.table(results);

    const invalidRows = rows.filter(
      row => !classifyStoredUrl(row.fraud_value)
    );

    console.log("\n===== 無法解析的資料 =====");

    console.table(
      invalidRows.map(row => ({
        fraud_id: row.fraud_id,
        fraud_value: row.fraud_value
      }))
    );

    const passed = results.filter(
      row => row.結果 === "PASS"
    ).length;

    console.log(
      `測試結果：${passed}/${results.length} 通過`
    );

    console.log("未修改任何 Azure 資料");

    if (passed !== results.length) {
      process.exitCode = 1;
    }

  } finally {
    if (pool) {
      await pool.close();
      console.log("資料庫連線已關閉");
    }
  }
}

testAzureIndex().catch(error => {
  console.error("測試失敗：", error.message);
  process.exitCode = 1;
});
