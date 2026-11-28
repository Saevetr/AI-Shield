const test = require("node:test");
const assert = require("node:assert/strict");
const createHarness = require("./check-harness.cjs");

const fraud = [
  {
    fraud_id: 1,
    fraud_type: "URL",
    fraud_value: "bad.example",
    description: "測試高風險網域",
    reported_count: 3,
    is_confirmed: true
  },
  {
    fraud_id: 2,
    fraud_type: "URL",
    fraud_value: "https://shop.example/fake",
    description: "測試高風險完整網址",
    reported_count: 1,
    is_confirmed: true
  }
];

async function analyze(message, options = {}) {
  const harness = createHarness({
    fraud,
    ...options
  });

  return harness.request(
    "post",
    "/analyze-message",
    { body: { message } }
  );
}

test("高風險網域正確命中", async () => {
  const res = await analyze(
    "請查看 https://bad.example/login"
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.isScam, true);
  assert.equal(res.body.level, "high");
  assert.equal(res.body.source, "database_found");
});

test("相似網域不誤判", async () => {
  const res = await analyze(
    "https://notbad.example"
  );

  assert.equal(res.body.status, "safe");
  assert.equal(res.body.isScam, false);
});

test("網址出現在其他網域路徑不誤判", async () => {
  const res = await analyze(
    "https://safe.example/bad.example"
  );

  assert.equal(res.body.isScam, false);
});

test("完整網址正確命中", async () => {
  const res = await analyze(
    "https://shop.example/fake"
  );

  assert.equal(res.body.isScam, true);
});

test("同網域不同路徑不誤判", async () => {
  const res = await analyze(
    "https://shop.example/normal"
  );

  assert.equal(res.body.isScam, false);
});

test("一般日常訊息正常分析", async () => {
  const res = await analyze(
    "今天晚上一起吃飯嗎？"
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.level, "low");
  assert.equal(res.body.isScam, false);
});

test("保留原本關鍵字分析", async () => {
  const res = await analyze(
    "請注意測試詞彙",
    {
      keywords: [{
        keyword_id: 1,
        keyword: "測試詞彙",
        risk_score: 85,
        category: "測試"
      }]
    }
  );

  assert.equal(res.body.level, "high");
  assert.equal(res.body.score, 85);
});

test("保留原本可疑話術分析", async () => {
  const res = await analyze(
    "保證獲利，請立即匯款"
  );

  assert.equal(res.body.level, "high");
  assert.equal(res.body.isScam, true);
});

test("索引過期時提供警示", async () => {
  const res = await analyze(
    "https://unknown.example",
    { staleUrlCache: true }
  );

  assert.match(
    res.body.reason,
    /未命中不代表安全/
  );
});

test("索引無法使用時回傳503", async () => {
  const res = await analyze(
    "https://bad.example",
    { failUrlCache: true }
  );

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.success, false);
});

test("保留原本API回傳格式", async () => {
  const res = await analyze(
    "https://bad.example"
  );

  assert.deepEqual(
    res.body.data,
    res.body.detail
  );

  assert.equal(
    res.body.detail.score,
    res.body.score
  );

  assert.ok(
    Array.isArray(res.body.matchedKeywords)
  );

  assert.ok(
    res.body.matchedKeywords.some(
      row => row.reason === "測試高風險網域"
    )
  );
});

const { SOURCE_CODE } = require(
  "../services/fraud-sync/mapper"
);

const governmentFraud = {
  fraud_id: 100,
  fraud_type: "URL",
  fraud_value: "government-test.example",
  description: "測試政府歷史涉詐網站公告",
  source: SOURCE_CODE,
  reported_count: 0,
  is_confirmed: false,
  blockable: false
};

const suspectedFraud = {
  fraud_id: 101,
  fraud_type: "URL",
  fraud_value: "suspected-test.example",
  description: "測試一般疑似涉詐網址",
  source: "MEMBER_DATA",
  reported_count: 0,
  is_confirmed: false
};

const combinedFraud = [
  ...fraud,
  governmentFraud,
  suspectedFraud
];

test("政府歷史公告正確回傳60分及中風險", async () => {
  const res = await analyze(
    "https://government-test.example",
    { fraud: combinedFraud }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.score, 60);
  assert.equal(res.body.level, "medium");
  assert.equal(res.body.isScam, true);
  assert.equal(res.body.source, "database_found");
  assert.equal(res.body.urlRisk.governmentCount, 1);
  assert.equal(res.body.urlRisk.confirmedCount, 0);
});

test("政府歷史公告保留來源及警示文字", async () => {
  const res = await analyze(
    "https://government-test.example",
    { fraud: combinedFraud }
  );

  assert.match(
    res.body.reason,
    /政府歷史涉詐網站公告/
  );

  assert.match(
    res.body.reason,
    /不代表網站目前仍在運作/
  );

  assert.ok(
    res.body.matchedKeywords.some(row =>
      row.source === SOURCE_CODE &&
      row.reason.includes("曾列入政府涉詐網站公告")
    )
  );
});

test("已確認涉詐網址保留通報加分", async () => {
  const res = await analyze(
    "https://bad.example",
    { fraud: combinedFraud }
  );

  assert.equal(res.body.score, 88);
  assert.equal(res.body.level, "high");
  assert.equal(res.body.urlRisk.confirmedCount, 1);
});

test("一般疑似涉詐網址回傳70分", async () => {
  const res = await analyze(
    "https://suspected-test.example",
    { fraud: combinedFraud }
  );

  assert.equal(res.body.score, 70);
  assert.equal(res.body.level, "medium");
  assert.equal(res.body.urlRisk.suspectedCount, 1);
});

test("政府公告搭配高風險話術提升整體風險", async () => {
  const res = await analyze(
    "保證獲利 https://government-test.example",
    { fraud: combinedFraud }
  );

  assert.equal(res.body.score, 85);
  assert.equal(res.body.level, "high");
  assert.equal(res.body.urlRisk.score, 60);
  assert.equal(res.body.urlRisk.hasGovernmentRecord, true);
});

test("混合來源取最高風險並保留各項來源", async () => {
  const res = await analyze(
    "https://government-test.example https://bad.example",
    { fraud: combinedFraud }
  );

  assert.equal(res.body.score, 88);
  assert.equal(res.body.level, "high");
  assert.equal(res.body.urlRisk.governmentCount, 1);
  assert.equal(res.body.urlRisk.confirmedCount, 1);
});

test("政府公告相似網域不誤判", async () => {
  const res = await analyze(
    "https://notgovernment-test.example",
    { fraud: combinedFraud }
  );

  assert.equal(res.body.isScam, false);
  assert.equal(res.body.urlRisk.governmentCount, 0);
  assert.equal(res.body.urlRisk.score, 0);
});

test("政府網域出現在其他網址路徑不誤判", async () => {
  const res = await analyze(
    "https://normal.example/government-test.example",
    { fraud: combinedFraud }
  );

  assert.equal(res.body.isScam, false);
  assert.equal(res.body.urlRisk.governmentCount, 0);
});

test("查無網址紀錄不代表安全", async () => {
  const res = await analyze(
    "https://unknown-test.example",
    { fraud: combinedFraud }
  );

  assert.equal(res.body.score, 15);
  assert.equal(res.body.level, "low");
  assert.equal(res.body.isScam, false);
  assert.match(res.body.message, /不代表安全/);
});

test("政府公告索引過期警示及API格式相容", async () => {
  const res = await analyze(
    "https://government-test.example",
    {
      fraud: combinedFraud,
      staleUrlCache: true
    }
  );

  assert.equal(res.body.score, 60);
  assert.equal(res.body.urlIndexStale, true);
  assert.match(res.body.reason, /未命中不代表安全/);

  assert.deepEqual(
    res.body.data,
    res.body.detail
  );

  assert.deepEqual(
    res.body.urlRisk,
    res.body.detail.urlRisk
  );
});
