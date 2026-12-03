const {
  classifyStoredUrl
} = require("./urlMatcher");

const {
  extractUrls
} = require("./urlExtractor");

const {
  normalizeLegacyValues
} = require("./legacyNormalizer");

function addToIndex(index, key, row) {
  if (!index.has(key)) {
    index.set(key, []);
  }

  index.get(key).push(row);
}

function buildUrlIndex(rows) {
  const domains = new Map();
  const fullUrls = new Map();

  let invalid = 0;
  let repaired = 0;

  for (const row of rows) {
    const original = classifyStoredUrl(row.fraud_value);

    const values = original
      ? [row.fraud_value]
      : normalizeLegacyValues(row.fraud_value);

    if (values.length === 0) {
      invalid++;
      continue;
    }

    if (!original) {
      repaired++;
    }

    for (const value of values) {
      const stored = classifyStoredUrl(value);

      if (!stored) continue;

      if (stored.type === "domain") {
        addToIndex(domains, stored.hostname, row);
      } else {
        addToIndex(fullUrls, stored.fullUrl, row);
      }
    }
  }

  return {
    domains,
    fullUrls,
    invalid,
    repaired,
    total: rows.length
  };
}

function searchUrlIndex(message, index) {
  const urls = extractUrls(message);
  const matches = new Set();

  for (const url of urls) {
    const domainRows =
      index.domains.get(url.hostname) || [];

    const fullUrlRows =
      index.fullUrls.get(url.fullUrl) || [];

    for (const row of domainRows) {
      matches.add(row);
    }

    for (const row of fullUrlRows) {
      matches.add(row);
    }
  }

  return [...matches];
}

module.exports = {
  buildUrlIndex,
  searchUrlIndex
};
