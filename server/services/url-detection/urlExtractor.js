const { parseUrl } = require("./urlParser");

function extractUrls(message) {
  const text = String(message || "");

  const pattern =
    /https?:\/\/[^\s<>"'，。！？；、（）【】「」]+|(?<![\w.@/-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*(?::\d+)?(?:[/?#][^\s<>"'，。！？；、（）【】「」]*)?/gi;

  const candidates = text.match(pattern) || [];

  const results = new Map();

  for (const candidate of candidates) {
    const cleaned = candidate.replace(
      /[.,!?;:)\]}]+$/g,
      ""
    );

    const parsed = parseUrl(cleaned);

    if (!parsed) continue;

    if (!results.has(parsed.fullUrl)) {
      results.set(parsed.fullUrl, parsed);
    }
  }

  return [...results.values()];
}

module.exports = {
  extractUrls
};
