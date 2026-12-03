const {
  connectDatabase,
  getExistingUrls
} = require("../fraud-sync/database");

const {
  buildUrlIndex,
  searchUrlIndex
} = require("./urlIndex");

const REFRESH_INTERVAL_MS = 30 * 60 * 1000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 60 * 1000;
const MIN_RETAIN_RATIO = 0.9;

let lastAttemptAt = null;

let currentIndex = null;
let lastUpdatedAt = null;
let lastError = null;
let refreshPromise = null;
let timer = null;

async function loadIndex() {
  let pool;
  lastAttemptAt = Date.now();

  try {
    pool = await connectDatabase();

    const rows = await getExistingUrls(pool);

    if (rows.length === 0) {
      throw new Error("網址資料為空，取消更新");
    }

    const newIndex = buildUrlIndex(rows);

    if (
      newIndex.domains.size === 0 &&
      newIndex.fullUrls.size === 0
    ) {
      throw new Error("沒有有效網址，取消更新");
    }

    if (currentIndex) {
      const previousCount = currentIndex.total;
      const newCount = newIndex.total;

      const previousValid =
        previousCount - currentIndex.invalid;

      const newValid =
        newCount - newIndex.invalid;

      if (
        newCount < previousCount * MIN_RETAIN_RATIO ||
        newValid < previousValid * MIN_RETAIN_RATIO
      ) {
        throw new Error(
          `網址資料量異常：原有 ${previousCount} 筆，` +
          `本次 ${newCount} 筆，取消索引更新`
        );
      }
    }

    currentIndex = newIndex;
    lastUpdatedAt = new Date().toISOString();
    lastError = null;

    console.log(
      "[URL Cache] 索引更新成功：",
      newIndex.total,
      "筆"
    );

    return getCacheStatus();

  } catch (error) {
    lastError = error.message;

    console.error(
      "[URL Cache] 更新失敗，保留既有索引：",
      error.message
    );

    throw error;

  } finally {
    if (pool) {
      await pool.close().catch(error => {
        console.error(
          "[URL Cache] 關閉連線失敗：",
          error.code
        );
      });
    }
  }
}

async function refreshUrlIndex() {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = loadIndex().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

function getCacheAgeMs() {
  if (!lastUpdatedAt) return Infinity;

  return Math.max(
    0,
    Date.now() - Date.parse(lastUpdatedAt)
  );
}

async function searchCachedUrls(message) {
  const expired =
    getCacheAgeMs() >= REFRESH_INTERVAL_MS;

  const canRetry =
    lastAttemptAt === null ||
    Date.now() - lastAttemptAt >= RETRY_INTERVAL_MS;

  if (!currentIndex && !refreshPromise && !canRetry) {
    throw new Error("網址索引暫時無法使用");
  }

  if (!currentIndex || expired) {
    if (refreshPromise || canRetry) {
      try {
        await refreshUrlIndex();
      } catch (error) {
        if (!currentIndex) throw error;
      }
    }
  }

  if (!currentIndex ||
      getCacheAgeMs() >= MAX_STALE_MS) {
    throw new Error("網址索引暫時無法使用");
  }

  return searchUrlIndex(message, currentIndex);
}

function getCacheStatus() {
  return {
    ready: currentIndex !== null,
    total: currentIndex?.total || 0,
    domains: currentIndex?.domains.size || 0,
    fullUrls: currentIndex?.fullUrls.size || 0,
    repaired: currentIndex?.repaired || 0,
    invalid: currentIndex?.invalid || 0,
    lastUpdatedAt,
    lastError,
    ageSeconds: lastUpdatedAt
      ? Math.floor(getCacheAgeMs() / 1000)
      : null,
    stale: getCacheAgeMs() >= REFRESH_INTERVAL_MS,
    usable: currentIndex !== null &&
      getCacheAgeMs() < MAX_STALE_MS,
    refreshing: refreshPromise !== null,
    refreshIntervalMinutes:
      REFRESH_INTERVAL_MS / 60000
  };
}

function startAutoRefresh(intervalMs = REFRESH_INTERVAL_MS) {
  if (timer) return;

  if (!Number.isSafeInteger(intervalMs) || intervalMs < 100) {
    throw new Error("索引刷新間隔設定錯誤");
  }

  timer = setInterval(() => {
    refreshUrlIndex().catch(() => {});
  }, intervalMs);

  timer.unref();
}

function stopAutoRefresh() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = {
  refreshUrlIndex,
  searchCachedUrls,
  getCacheStatus,
  startAutoRefresh,
  stopAutoRefresh
};
