const { domainToASCII } = require("node:url");
const { isIP } = require("node:net");

function normalizeHostname(value) {
  const text = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");

  if (!text || /[\s/:@?#\\%]/.test(text)) {
    return null;
  }

  const hostname = domainToASCII(text);

  if (!hostname || hostname.length > 253 || isIP(hostname)) {
    return null;
  }

  const labels = hostname.split(".");

  if (labels.length < 2) return null;

  const valid = labels.every(label =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)
  );

  if (!valid || /^\d+$/.test(labels.at(-1))) {
    return null;
  }

  return hostname;
}

function parseUrl(value) {
  const text = String(value || "").trim();

  if (!text || /[\s\\]/.test(text)) return null;

  try {
    const url = new URL(
      /^https?:\/\//i.test(text)
        ? text
        : `https://${text}`
    );

    if (!["http:", "https:"].includes(url.protocol)) {
      return null;
    }

    const hostname = normalizeHostname(url.hostname);

    if (!hostname) return null;

    return {
      original: text,
      hostname,
      fullUrl: url.href
    };

  } catch {
    return null;
  }
}

function matchesDomain(input, storedDomain) {
  const parsed = parseUrl(input);
  const domain = normalizeHostname(storedDomain);

  if (!parsed || !domain) return false;

  return parsed.hostname === domain;
}

module.exports = {
  normalizeHostname,
  parseUrl,
  matchesDomain
};
