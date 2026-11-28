const {
  normalizeHostname,
  parseUrl
} = require("./urlParser");

const {
  extractUrls
} = require("./urlExtractor");

function classifyStoredUrl(value) {
  const text = String(value || "").trim();

  const domain = normalizeHostname(text);

  if (domain) {
    return {
      type: "domain",
      hostname: domain
    };
  }

  const parsed = parseUrl(text);

  if (!parsed) return null;

  return {
    type: "url",
    hostname: parsed.hostname,
    fullUrl: parsed.fullUrl
  };
}

function matchStoredUrl(input, storedValue) {
  const parsed = parseUrl(input);
  const stored = classifyStoredUrl(storedValue);

  if (!parsed || !stored) return false;

  if (stored.type === "domain") {
    return parsed.hostname === stored.hostname;
  }

  return parsed.fullUrl === stored.fullUrl;
}

function matchMessageUrls(message, rows) {
  const urls = extractUrls(message);

  return rows.filter(row =>
    urls.some(url =>
      matchStoredUrl(url.original, row.fraud_value)
    )
  );
}

module.exports = {
  classifyStoredUrl,
  matchStoredUrl,
  matchMessageUrls
};
