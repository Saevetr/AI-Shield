
const CLOUD_API_URL =
  "https://ai-shield-m68d.onrender.com";

const configuredMode =
  process.env.EXPO_PUBLIC_API_MODE || "cloud";

if (
  configuredMode !== "offline" &&
  configuredMode !== "cloud"
) {
  throw new Error("Invalid API mode");
}

export const API_MODE = configuredMode;

export const IS_OFFLINE_MODE =
  API_MODE === "offline";

function resolveApiUrl(): string {
  if (IS_OFFLINE_MODE) {
    const localUrl =
      process.env.EXPO_PUBLIC_OFFLINE_API_URL;

    if (!localUrl) {
      throw new Error("尚未設定本機後端網址");
    }

    const url = new URL(localUrl);

    const host = url.hostname;
    const parts = host.split(".").map(Number);

    const validIp =
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) &&
      parts.every(n => n >= 0 && n <= 255);

    const privateIp = validIp && (
      parts[0] === 10 ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 172 &&
        parts[1] >= 16 && parts[1] <= 31)
    );

    const localHost =
      host === "localhost" ||
      host === "127.0.0.1" ||
      privateIp;

    if (
      !localHost ||
      !["http:", "https:"].includes(url.protocol) ||
      url.port !== "3100" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error("本機後端網址不正確");
    }

    return url.origin;
  }

  return (
    process.env.EXPO_PUBLIC_API_URL ||
    CLOUD_API_URL
  ).replace(/\/+$/, "");
}

export const API_BASE_URL = resolveApiUrl();

export const API_URL = API_BASE_URL;
