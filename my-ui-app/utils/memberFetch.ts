import { router } from "expo-router";
import { Alert } from "react-native";
import { logout } from "./auth";

import {
  API_BASE_URL,
  IS_OFFLINE_MODE
} from "./apiConfig";

import {
  getOfflineSession
} from "./offlineSession";

export async function memberFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  if (!IS_OFFLINE_MODE) {
    return fetch(input, init);
  }

  const url = new URL(input);

  if (url.origin !== API_BASE_URL) {
    throw new Error("禁止將本機 Token 傳送至其他伺服器");
  }

  const publicQuery = [
    "/api/check/check-phone",
    "/api/check/check-line"
  ].includes(url.pathname);

  const protectedPath = [
    "/api/check/blacklist",
    "/api/check/report",
    "/api/check/report-line",
    "/api/check/reports"
  ].includes(url.pathname) ||
    /^\/api\/check\/blacklist\/\d+$/.test(url.pathname);

  if (!publicQuery && !protectedPath) {
    throw new Error("本機會員 API 路徑不正確");
  }

  const session = await getOfflineSession();
  const headers = new Headers(init.headers);

  headers.delete("Authorization");

  if (session) {
    headers.set(
      "Authorization",
      `Bearer ${session.token}`
    );
  } else if (!publicQuery) {
    await logout();
    router.replace("/login");
    throw new Error("登入已失效，請重新登入");
  }

  const response = await fetch(input, {
    ...init,
    headers,
    redirect: "error"
  });

  if (response.status === 401 && session) {
    const current = await getOfflineSession();

    if (current?.token === session.token) {
      await logout();
      Alert.alert("登入已失效", "請重新登入本機測試帳號");
      router.replace("/login");
    }

    throw new Error("登入已失效，請重新登入");
  }

  return response;
}
