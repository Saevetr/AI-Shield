import {
  API_BASE_URL,
  IS_OFFLINE_MODE
} from "./apiConfig";

import { offlineAuthHeaders } from "./offlineSession";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getCurrentUser, setCurrentUser } from "./auth";

const PROFILE_AVATAR_URI_KEY = IS_OFFLINE_MODE
  ? "offline_profile_avatar_uri"
  : "profile_avatar_uri";
const PROFILE_DATA_KEY = IS_OFFLINE_MODE
  ? "offline_profile_data"
  : "profile_data";

export type SavedProfile = {
  avatarUri: string;
  birthday: string;
  email: string;
  displayEmail: string;
  gender: string;
  name: string;
  phone: string;
  membershipLevel?: string;
  userId?: number | string;
  customerId?: string;
};

export const DEFAULT_PROFILE: SavedProfile = {
  avatarUri: "",
  birthday: "",
  email: "",
  displayEmail: "尚未設定",
  gender: "",
  name: "使用者",
  phone: "",
  membershipLevel: "FREE",
};

export const isThirdPartyUser = (user: any): boolean => {
  if (!user) return false;
  const cid = String(user.customerId || user.customer_id || "").toUpperCase();
  const pass = String(user.password_hash || "").toUpperCase();
  const email = String(user.email || user.db_email || "").toLowerCase();

  return (
    cid.startsWith("GOOGLE") ||
    cid.startsWith("LINE") ||
    pass.startsWith("GOOGLE:") ||
    pass.startsWith("LINE:") ||
    email.endsWith("@line.local")
  );
};

/**
 * 從後端資料庫同步最新的個人資料
 */
export const syncProfileWithBackend = async (): Promise<SavedProfile> => {
  const API_URL =
    API_BASE_URL;

  try {
    const currentUser = await getCurrentUser();
    const identifier = currentUser?.user_id || currentUser?.userId || currentUser?.email || currentUser?.db_email;

    if (!identifier) {
      return await getSavedProfile();
    }

    const queryKey = currentUser?.user_id || currentUser?.userId ? "userId" : "email";
    const res = await fetch(
      `${API_URL}/api/auth/profile?${queryKey}=${encodeURIComponent(identifier)}`,
      {
        headers: await offlineAuthHeaders()
      }
    );
    const result = await res.json();

    if (res.ok && result.success && result.data) {
      const dbUser = result.data;
      const currentSaved = await getSavedProfile();
      const isThirdParty = isThirdPartyUser(dbUser) || isThirdPartyUser(currentUser);
      const realDbEmail = dbUser.db_email || dbUser.email || currentSaved.email || "";

      const syncedProfile: SavedProfile = {
        ...currentSaved,
        userId: dbUser.user_id,
        name: dbUser.username || currentSaved.name || "使用者",
        email: realDbEmail, // 🔒 永遠攜帶真實資料庫 Email
        displayEmail: isThirdParty ? "尚未設定" : (realDbEmail || "尚未設定"),
        phone: dbUser.phone || currentSaved.phone,
        membershipLevel: dbUser.membership_level || "FREE",
        customerId: dbUser.customer_id,
      };

      await saveProfile(syncedProfile);
      await setCurrentUser({ ...currentUser, ...dbUser, email: realDbEmail });

      return syncedProfile;
    }
  } catch (error) {
    console.warn("無法連接後端資料庫同步個人資料:", error);
  }

  return await getSavedProfile();
};

export const getSavedProfile = async (): Promise<SavedProfile> => {
  const savedProfileJson = await AsyncStorage.getItem(PROFILE_DATA_KEY);
  const legacyAvatarUri = (await AsyncStorage.getItem(PROFILE_AVATAR_URI_KEY)) ?? "";
  const currentUser = await getCurrentUser();
  const isThirdParty = isThirdPartyUser(currentUser);
  const realDbEmail = currentUser?.db_email || currentUser?.email || DEFAULT_PROFILE.email;

  const baseProfile: SavedProfile = {
    ...DEFAULT_PROFILE,
    name: currentUser?.username || currentUser?.displayName || currentUser?.name || DEFAULT_PROFILE.name,
    email: realDbEmail, // 🔒 攜帶真實資料庫 Email
    displayEmail: isThirdParty ? "尚未設定" : (realDbEmail || "尚未設定"),
    phone: currentUser?.phone || DEFAULT_PROFILE.phone,
    membershipLevel: currentUser?.membership_level || DEFAULT_PROFILE.membershipLevel,
    userId: currentUser?.user_id || currentUser?.userId,
    customerId: currentUser?.customer_id || currentUser?.customerId,
  };

  if (!savedProfileJson) {
    return {
      ...baseProfile,
      avatarUri: IS_OFFLINE_MODE ? "" : legacyAvatarUri,
    };
  }

  try {
    const savedProfile = JSON.parse(savedProfileJson) as Partial<SavedProfile>;

    if (
      IS_OFFLINE_MODE &&
      (
        !currentUser ||
        String(savedProfile.userId) !== String(currentUser.user_id)
      )
    ) {
      return baseProfile;
    }
    const savedIsThirdParty = isThirdParty || isThirdPartyUser(savedProfile);
    const resolvedDbEmail = savedProfile.email || baseProfile.email;

    return {
      ...baseProfile,
      ...savedProfile,
      name: savedProfile.name && savedProfile.name !== "麥片AI Shield" && savedProfile.name !== "使用者"
        ? savedProfile.name
        : baseProfile.name,
      email: resolvedDbEmail, // 🔒 永遠攜帶真實資料庫 Email
      displayEmail: savedIsThirdParty ? "尚未設定" : (resolvedDbEmail || "尚未設定"),
      phone: savedProfile.phone && savedProfile.phone !== "0912 345 678"
        ? savedProfile.phone
        : baseProfile.phone,
      membershipLevel: savedProfile.membershipLevel || baseProfile.membershipLevel,
      avatarUri: savedProfile.avatarUri ?? legacyAvatarUri,
    };
  } catch {
    return {
      ...baseProfile,
      avatarUri: IS_OFFLINE_MODE ? "" : legacyAvatarUri,
    };
  }
};

export const saveProfile = async (profile: SavedProfile) => {
  const nextProfile = {
    ...profile,
    avatarUri: (profile.avatarUri || "").trim(),
  };

  await AsyncStorage.setItem(PROFILE_DATA_KEY, JSON.stringify(nextProfile));

  if (nextProfile.avatarUri) {
    await AsyncStorage.setItem(PROFILE_AVATAR_URI_KEY, nextProfile.avatarUri);
    return;
  }

  await AsyncStorage.removeItem(PROFILE_AVATAR_URI_KEY);
};

export const getSavedProfileAvatar = async () => {
  return (await getSavedProfile()).avatarUri;
};

export const saveProfileAvatar = async (avatarUri: string) => {
  const savedProfile = await getSavedProfile();
  await saveProfile({ ...savedProfile, avatarUri });
};


