import AsyncStorage from
  "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import CallerIDModule from
  "../modules/caller-id/src/CallerIDModule";
import { IS_OFFLINE_MODE } from "./apiConfig";

const VERSION_KEY = "ai_shield_caller_loaded_version_v1";
const CHECK_INTERVAL = 5 * 60 * 1000;

let busy = false;
let lastAttempt = 0;

export function acquireCallerSync(): boolean {
  if (busy) return false;
  busy = true;
  return true;
}

export function releaseCallerSync(): void {
  busy = false;
}

export async function invalidateCallerVersion() {
  await AsyncStorage.removeItem(VERSION_KEY);
}

export async function autoSyncCallerList(): Promise<void> {
  const native = CallerIDModule;
  const apiKey = process.env.EXPO_PUBLIC_CALLER_ID_API_KEY;

  if (
    IS_OFFLINE_MODE ||
    Platform.OS !== "ios" ||
    !native ||
    !apiKey?.trim() ||
    __DEV__ ||
    process.env.EXPO_PUBLIC_CALLER_ID_DEMO === "true"
  ) {
    return;
  }

  if (Date.now() - lastAttempt < CHECK_INTERVAL) return;
  if (!acquireCallerSync()) return;

  lastAttempt = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    120000
  );

  try {
    if (!(await native.checkAppGroup())) return;
    if ((await native.getStatus()) !== "enabled") return;

    const response = await fetch(
      "https://ai-shield-caller-id.onrender.com/api/caller-id/list",
      {
        headers: {
          "x-caller-id-key": apiKey.trim()
        },
        signal: controller.signal
      }
    );

    if (!response.ok) {
      throw new Error("電話名單下載失敗");
    }

    const result = await response.json();

    if (
      result.success !== true ||
      typeof result.version !== "string" ||
      !/^[a-f0-9]{64}$/.test(result.version) ||
      typeof result.updatedAt !== "string" ||
      !Number.isFinite(Date.parse(result.updatedAt)) ||
      !Array.isArray(result.data) ||
      result.total !== result.data.length ||
      result.total === 0 ||
      !result.data.every(
        (item: any) =>
          item &&
          Number.isSafeInteger(item.phoneNumber) &&
          /^8869[0-9]{8}$/.test(String(item.phoneNumber)) &&
          typeof item.label === "string" &&
          item.label.trim().length > 0
      )
    ) {
      throw new Error("電話名單驗證失敗");
    }

    const unique = new Set(
      result.data.map((item: any) => item.phoneNumber)
    );

    if (unique.size !== result.total) {
      throw new Error("電話名單包含重複資料");
    }

    const local = await native.getListInfo();
    const loadedVersion = await AsyncStorage.getItem(
      VERSION_KEY
    );

    if (
      loadedVersion === result.version &&
      local.total === result.total &&
      local.updatedAt
    ) {
      console.log("[Caller Sync] 名單版本相同");
      return;
    }

    await invalidateCallerVersion();

    const info = await native.saveCallerList(
      JSON.stringify(result)
    );

    if (info.total !== result.total) {
      throw new Error("名單儲存筆數不符");
    }

    const loaded = await native.reloadExtension();

    if (loaded !== true) {
      throw new Error("CallKit載入失敗");
    }

    await AsyncStorage.setItem(
      VERSION_KEY,
      result.version
    );

    console.log(
      "[Caller Sync] 自動同步成功：",
      info.total
    );

  } catch {
    console.warn(
      "[Caller Sync] 同步未完成，下次符合間隔時重試"
    );
  } finally {
    clearTimeout(timer);
    releaseCallerSync();
  }
}
