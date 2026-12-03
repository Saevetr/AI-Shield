import { IS_OFFLINE_MODE } from "./apiConfig";
import {
  getOfflineSession,
  revokeOfflineSession,
  clearOfflineSession
} from "./offlineSession";
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = IS_OFFLINE_MODE
  ? "offline_isLoggedIn"
  : "isLoggedIn";
const LEGACY_WEB_KEY = "isLogin";
const USER_KEY = IS_OFFLINE_MODE
  ? "offline_current_user_data"
  : "current_user_data";
const LEGACY_USER_KEY = "user";

const getWebStorage = () => {
  if (IS_OFFLINE_MODE) return null;
  try {
    return (globalThis as any).localStorage || null;
  } catch {
    return null;
  }
};

const parseLoginValue = (value: string | null) => {
  if (!value) return false;

  try {
    return JSON.parse(value) === true;
  } catch {
    return value === "true";
  }
};

export const setCurrentUser = async (user: any) => {
  if (!user) return;

  if (IS_OFFLINE_MODE) {
    const session = await getOfflineSession();

    if (!session || user.user_id !== session.userId) {
      throw new Error("本機會員身分不一致");
    }
  }
  const userJson = JSON.stringify(user);
  const storage = getWebStorage();

  if (storage) {
    storage.setItem(USER_KEY, userJson);
    storage.setItem(LEGACY_USER_KEY, userJson);
  }

  await AsyncStorage.setItem(USER_KEY, userJson);
};

export const getCurrentUser = async (): Promise<any | null> => {
  if (IS_OFFLINE_MODE) {
    const session = await getOfflineSession();
    if (!session) return null;

    const raw = await AsyncStorage.getItem(USER_KEY);
    if (!raw) return null;

    try {
      const user = JSON.parse(raw);
      return user?.user_id === session.userId
        ? user
        : null;
    } catch {
      return null;
    }
  }

  const storage = getWebStorage();
  const webUserJson = storage?.getItem(USER_KEY) ?? storage?.getItem(LEGACY_USER_KEY);

  if (webUserJson) {
    try {
      return JSON.parse(webUserJson);
    } catch {
      // ignore
    }
  }

  const asyncUserJson = await AsyncStorage.getItem(USER_KEY);
  if (asyncUserJson) {
    try {
      return JSON.parse(asyncUserJson);
    } catch {
      // ignore
    }
  }

  return null;
};

export const setLogin = async (value: boolean, user?: any) => {
  if (IS_OFFLINE_MODE && value) {
    const session = await getOfflineSession();

    if (!session || user?.user_id !== session.userId) {
      throw new Error("本機登入身分驗證失敗");
    }
  }

  if (IS_OFFLINE_MODE && !value) {
    await clearOfflineSession();
    await AsyncStorage.removeItem(USER_KEY);
  }

  const serializedValue = JSON.stringify(value);
  const storage = getWebStorage();

  if (storage) {
    storage.setItem(KEY, serializedValue);
    storage.setItem(LEGACY_WEB_KEY, serializedValue);
    if (user) {
      const userJson = JSON.stringify(user);
      storage.setItem(USER_KEY, userJson);
      storage.setItem(LEGACY_USER_KEY, userJson);
    }
  }

  await AsyncStorage.setItem(KEY, serializedValue);
  if (user) {
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
  }
};

export const getLogin = async () => {
  if (IS_OFFLINE_MODE) {
    return Boolean(await getCurrentUser()) &&
      parseLoginValue(await AsyncStorage.getItem(KEY));
  }

  const storage = getWebStorage();
  const webValue = storage?.getItem(KEY) ?? storage?.getItem(LEGACY_WEB_KEY);

  if (webValue !== null && webValue !== undefined) {
    return parseLoginValue(webValue);
  }

  const value = await AsyncStorage.getItem(KEY);
  return parseLoginValue(value);
};

export const logout = async () => {
  if (IS_OFFLINE_MODE) {
    try {
      await revokeOfflineSession();
    } catch {
      // 網路失敗時仍清除本機登入資料
    } finally {
      await clearOfflineSession();

      await AsyncStorage.multiRemove([
        KEY,
        USER_KEY,
        "offline_profile_data",
        "offline_profile_avatar_uri"
      ]);
    }

    return;
  }

  const storage = getWebStorage();

  if (storage) {
    storage.removeItem(KEY);
    storage.removeItem(LEGACY_WEB_KEY);
    storage.removeItem(LEGACY_USER_KEY);
    storage.removeItem(USER_KEY);
  }

  await AsyncStorage.removeItem(KEY);
  await AsyncStorage.removeItem(USER_KEY);
  await AsyncStorage.removeItem("profile_data");
};
