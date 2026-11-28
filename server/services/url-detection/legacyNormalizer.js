const {
  classifyStoredUrl
} = require("./urlMatcher");

function normalizeLegacyValues(value) {
  const text = String(value || "").trim();

  if (!text) return [];

  const candidates = text
    .split(/\s*\|+\s*/)
    .map(item => item.trim())
    .map(item => item.replace(/^;+\s*/, ""))
    .filter(Boolean);

  const results = new Map();

  for (const candidate of candidates) {
    const parsed = classifyStoredUrl(candidate);

    if (!parsed) continue;

    const key = parsed.type === "domain"
      ? `domain:${parsed.hostname}`
      : `url:${parsed.fullUrl}`;

    if (!results.has(key)) {
      results.set(key, candidate);
    }
  }

  return [...results.values()];
}

module.exports = {
  normalizeLegacyValues
};
