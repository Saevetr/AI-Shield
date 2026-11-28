const { fetchFraudData } = require("./fetcher");

const {
  cleanFraudData,
  normalizeDomain
} = require("./cleaner");

const {
  connectDatabase,
  getExistingUrls
} = require("./database");

function extractHostname(value) {
  const text = String(value || "").trim();

  if (!text) return null;

  try {
    const url = new URL(
      /^https?:\/\//i.test(text)
        ? text
        : `https://${text}`
    );

    if (url.username || url.password) {
      return null;
    }

    return normalizeDomain(url.hostname);
  } catch {
    return null;
  }
}

async function dryRun() {
  let pool;

  console.log("===== AI Shield 模擬匯入 =====");

  try {
    const csv = await fetchFraudData();
    const cleaned = cleanFraudData(csv);

    console.log("政府有效網域：", cleaned.records.length);

    pool = await connectDatabase();

    const existing = await getExistingUrls(pool);

    console.log("Azure 現有網址：", existing.length);

    const existingDomains = new Set();
    const existingUrlHosts = new Set();

    let invalidExisting = 0;

    for (const row of existing) {
      const value = String(row.fraud_value || "").trim();

      const domain = normalizeDomain(value);

      if (domain) {
        existingDomains.add(domain);
        continue;
      }

      const hostname = extractHostname(value);

      if (hostname) {
        existingUrlHosts.add(hostname);
      } else {
        invalidExisting++;
      }
    }

    const newRecords = [];
    const existingRecords = [];
    const relatedRecords = [];

    console.time("新舊資料比對耗時");

    for (const record of cleaned.records) {
      const domain = record.fraud_value;

      if (existingDomains.has(domain)) {
        existingRecords.push(record);
      } else if (existingUrlHosts.has(domain)) {
        relatedRecords.push(record);
      } else {
        newRecords.push(record);
      }
    }

    console.timeEnd("新舊資料比對耗時");

    const stats = {
      政府原始資料: cleaned.stats.total,
      政府有效網域: cleaned.records.length,
      Azure現有網址: existing.length,
      Azure現有純網域: existingDomains.size,
      Azure完整網址的不重複主機名稱: existingUrlHosts.size,
      Azure無法解析資料: invalidExisting,
      已有相同網域: existingRecords.length,
      已有相關完整網址: relatedRecords.length,
      全新網域: newRecords.length,
      預計新增網域:
        newRecords.length + relatedRecords.length,
      預計刪除資料: 0,
      實際寫入資料: 0
    };

    console.log("\n===== 模擬匯入統計 =====");
    console.table(stats);

    console.log("\n===== 全新網域範例 =====");
    console.log(newRecords.slice(0, 3));

    console.log("\n===== 已有相同網域範例 =====");
    console.log(existingRecords.slice(0, 3));

    console.log("\n===== 已有相關完整網址範例 =====");
    console.log(relatedRecords.slice(0, 3));

    console.log("\n===== 模擬匯入完成 =====");
    console.log("沒有新增、修改或刪除 Azure 資料");

  } finally {
    if (pool) {
      await pool.close();
      console.log("資料庫連線已關閉");
    }
  }
}

dryRun().catch(error => {
  console.error("模擬匯入失敗：", error.code || error.name);
  process.exitCode = 1;
});
