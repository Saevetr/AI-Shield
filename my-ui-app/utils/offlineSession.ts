
import * as SecureStore from "expo-secure-store";
import { API_BASE_URL, IS_OFFLINE_MODE } from "./apiConfig";

const SESSION_KEY = "ai_shield_offline_session_v1";

type OfflineSession = {
  token: string;
  expiresAt: string;
  userId: number;
  origin: string;
};

export async function saveOfflineSession(
  token: string,
  expiresAt: string,
  userId: number
): Promise<void> {
  if (!IS_OFFLINE_MODE) {
    throw new Error("目前不是本機測試模式");
  }

  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token) ||
    typeof expiresAt !== "string" ||
    !Number.isFinite(Date.parse(expiresAt)) ||
    Date.parse(expiresAt) <= Date.now() ||
    !Number.isSafeInteger(userId) ||
    userId <= 0
  ) {
    throw new Error("登入工作階段資料不正確");
  }

  if (!(await SecureStore.isAvailableAsync())) {
    throw new Error("裝置不支援安全儲存");
  }

  const session: OfflineSession = {
    token,
    expiresAt,
    userId,
    origin: API_BASE_URL
  };

  await SecureStore.setItemAsync(
    SESSION_KEY,
    JSON.stringify(session),
    {
      keychainAccessible:
        SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY
    }
  );
}

export async function clearOfflineSession(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}

export async function getOfflineSession():
  Promise<OfflineSession | null> {
  if (!IS_OFFLINE_MODE) return null;

  const raw = await SecureStore.getItemAsync(SESSION_KEY);

  if (!raw) return null;

  try {
    const session = JSON.parse(raw) as OfflineSession;

    if (
      typeof session.token !== "string" ||
      !/^[a-f0-9]{64}$/.test(session.token) ||
      !Number.isFinite(Date.parse(session.expiresAt)) ||
      Date.parse(session.expiresAt) <= Date.now() ||
      !Number.isSafeInteger(session.userId) ||
      session.userId <= 0 ||
      session.origin !== API_BASE_URL
    ) {
      await clearOfflineSession();
      return null;
    }

    return session;

  } catch {
    await clearOfflineSession();
    return null;
  }
}

export async function offlineAuthHeaders():
  Promise<Record<string, string>> {
  if (!IS_OFFLINE_MODE) return {};

  const session = await getOfflineSession();

  if (!session) {
    throw new Error("登入已失效，請重新登入");
  }

  return {
    Authorization: `Bearer ${session.token}`
  };
}

export async function revokeOfflineSession(): Promise<void> {
  try {
    const session = await getOfflineSession();

    if (session) {
      const controller = new AbortController();

      const timer = setTimeout(
        () => controller.abort(),
        5000
      );

      try {
        await fetch(
          `${API_BASE_URL}/api/auth/logout`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${session.token}`
            },
            signal: controller.signal,
            redirect: "error"
          }
        );
      } finally {
        clearTimeout(timer);
      }
    }
  } finally {
    await clearOfflineSession();
  }
}
