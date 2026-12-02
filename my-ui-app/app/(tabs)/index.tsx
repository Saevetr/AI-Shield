import { AppState as HomeAppState } from "react-native";
import {
  Platform,
} from "react-native";
import { API_BASE_URL } from "../../utils/apiConfig";
﻿
import { useCallback, useEffect, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "@/components/app-text";
import { router, useFocusEffect } from "expo-router";
import {
  Alert,
  Image,
  Linking,
  SafeAreaView,
  ScrollView,
  Switch,
  TouchableOpacity,
  View,
} from "react-native";

import { getSavedProfile } from "@/utils/profile";
import { APP_ROUTES } from "@/constants/app-routes";

import { homeStyles as styles } from "../../styles/tabs.styles";
const ScreenBroadcastPicker = Platform.OS === "ios"
  ? require("../../modules/screen-protection/src/ScreenProtectionView").default
  : null;
const ScreenProtection = Platform.OS === "ios"
  ? require("expo").requireOptionalNativeModule("ScreenProtection")
  : null;
const secondaryActions = [
  {
    title: "訊息分析",
    subtitle: "分析可疑訊息",
    icon: "chatbubble-ellipses",
    color: "#6366f1",
    route: "/message-query",
  },
  {
    title: "圖片辨識",
    subtitle: "上傳圖片分析",
    icon: "camera",
    color: "#0ea5e9",
    route: "/(tabs)/chat",
  },
];

const policeAntiFraudImages = [
  "303447891089821696",
  "307800369688219648",
  "311070782635642880",
  "311071380659507200",
  "312760951986196480",
  "315057597004648448",
  "315058028967628800",
  "315058433713770496",
  "316133041913204736",
  "316133152084987904",
  "293207090040672256",
  "293207324460322816",
  "293207516261650432",
  "302359920471183360",
  "302360029422424064",
  "302360158967697408",
  "304544162487734272",
  "305619682554023936",
  "307800194873823232",
  "307801227138174976",
  "309867247235502080",
  "311071034113527808",
  "305620426418032640",
  "307800762451234816",
  "309867647183360000",
  "311071767189786624",
].map(
  (id) =>
    `https://165dashboard.tw/CIB_DWS_API/api/DownloadArea/GetDownlodAreaImage?id=${id}`
);

const API_URL =
  API_BASE_URL;

const getRandomAntiFraudImage = (currentImage?: string) => {
  const availableImages = policeAntiFraudImages.filter((image) => image !== currentImage);
  const imagePool = availableImages.length > 0 ? availableImages : policeAntiFraudImages;

  return imagePool[Math.floor(Math.random() * imagePool.length)];
};
const LINE_BOT_URL = "https://lin.ee/u1DovSF";

const openLineBot = async () => {
  try {
    await Linking.openURL(LINE_BOT_URL);
  } catch {
    Alert.alert(
      "無法開啟 LINE",
      "請確認網路連線，或至 LINE 搜尋 @322ytkwc。"
    );
  }
};

const compactCard = { flex: 1, minWidth: 0, backgroundColor: "#E1F5E9", borderColor: "#B9E4C9", borderWidth: 1, borderRadius: 16, padding: 12, gap: 5 } as const;

export default function HomeScreen() {
  const [screenActive, setScreenActive] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  useEffect(() => {
    if (!ScreenProtection) return;
    const refresh = () => ScreenProtection.getStatus().then((active: boolean) => {
      setScreenActive(active);
      if (active) setShowPicker(false);
    }).catch(() => {});
    refresh();
    const timer = setInterval(refresh, 2000);
    const sub = HomeAppState.addEventListener("change", refresh);
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  const [policeAntiFraudImage, setPoliceAntiFraudImage] = useState(() =>
    getRandomAntiFraudImage()
  );
  const [avatarUri, setAvatarUri] = useState("");
  const [stats, setStats] = useState<{
    totalScamRecords: number | null;
    todayReports: number | null;
    systemStatus: string;
  }>({
    totalScamRecords: null,
    todayReports: null,
    systemStatus: "資料載入中",
  });

  const [statsStatus, setStatsStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");

  const statsColor =
    statsStatus === "ready"
      ? "#10b981"
      : statsStatus === "error"
        ? "#d97706"
        : "#94a3b8";

  useEffect(() => {
    policeAntiFraudImages.forEach((image) => {
      Image.prefetch(image);
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      let isMounted = true;

      const loadSavedProfile = async () => {
        const savedProfile = await getSavedProfile();
        if (isMounted) setAvatarUri(savedProfile.avatarUri);
      };

      const loadHomeStats = async () => {
        if (isMounted) {
          setStatsStatus("loading");
          setStats({
            totalScamRecords: null,
            todayReports: null,
            systemStatus: "資料載入中",
          });
        }

        try {
          const res = await fetch(
            `${API_URL}/api/info/home/stats`
          );

          if (!res.ok) {
            throw new Error("統計資料查詢失敗");
          }

          const data = await res.json();

          if (!data.success || !data.data) {
            throw new Error("統計資料格式錯誤");
          }

          const total = data.data.totalScamRecords;
          const reports = data.data.todayReports;

          if (
            !Number.isSafeInteger(total) ||
            total < 0 ||
            !Number.isSafeInteger(reports) ||
            reports < 0
          ) {
            throw new Error("統計數字無效");
          }

          if (isMounted) {
            setStats({
              totalScamRecords: total,
              todayReports: reports,
              systemStatus: "資料查詢正常",
            });

            setStatsStatus("ready");
          }
        } catch {
          if (isMounted) {
            setStats({
              totalScamRecords: null,
              todayReports: null,
              systemStatus: "資料暫時無法取得",
            });

            setStatsStatus("error");
          }
        }
      };

      void loadSavedProfile();
      void loadHomeStats();

      const appStateSubscription =
        HomeAppState.addEventListener("change", (state) => {
          if (state === "active" && isMounted) {
            void loadHomeStats();
          }
        });

      setPoliceAntiFraudImage((currentImage) => getRandomAntiFraudImage(currentImage));

      const imageTimer = setInterval(() => {
        setPoliceAntiFraudImage((currentImage) => getRandomAntiFraudImage(currentImage));
      }, 6000);

      return () => {
        isMounted = false;
        clearInterval(imageTimer);
        appStateSubscription.remove();
      };
    }, [])
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={styles.logoWrap}>
            <Image
              source={require("@/assets/images/logo.png")}
              style={styles.logo}
              resizeMode="contain"
            />
          </View>

          <TouchableOpacity
            style={styles.profileButton}
            onPress={() => router.push("/(tabs)/profile")}
            activeOpacity={0.78}
          >
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.profileAvatarImage} />
            ) : (
              <Ionicons name="person-outline" size={32} color="#1d2738" />
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.heroCard}>
          <View style={styles.heroTextBlock}>
            <Text style={styles.heroTitle}>AI 智能防詐，守護你的每一通訊息</Text>
            <Text style={styles.heroSubtitle}>即時偵測、風險提示，遇到可疑內容先查證。</Text>

            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8, gap: 6, flexWrap: "wrap" }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: statsColor }} />
              <Text style={{ fontSize: 11, fontWeight: "800", color: statsColor }}>
                {stats.systemStatus}
              </Text>
              <Text style={{ fontSize: 11, color: "#cbd5e1" }}>・</Text>
              <Text style={{ fontSize: 11, color: "#64748b", fontWeight: "700" }}>
                {stats.totalScamRecords !== null
                  ? `已收錄 ${stats.totalScamRecords.toLocaleString()} 筆防詐資料`
                  : statsStatus === "loading"
                    ? "正在取得防詐資料"
                    : "請稍後重新查詢"}
              </Text>
            </View>
          </View>
          <View style={styles.heroIconCircle}>
            <Ionicons name="shield-checkmark" size={30} color="#2f7df6" />
          </View>
        </View>

        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>立即查詢</Text>
          <Text style={styles.sectionHint}>先查證，再行動</Text>
        </View>

        <TouchableOpacity
          style={styles.primaryQueryCard}
          onPress={() => router.push("/risk-query" as never)}
          activeOpacity={0.84}
        >
          <View style={styles.primaryIconGroup}>
            <View style={[styles.primaryIconCircle, styles.phoneIconCircle]}>
              <Ionicons name="call" size={30} color="#2f73df" />
            </View>
            <View style={[styles.primaryIconCircle, styles.lineIconCircle]}>
              <Image
                source={require("@/assets/images/line.png")}
                style={styles.primaryLineIcon}
                resizeMode="contain"
              />
            </View>
          </View>

          <View style={styles.primaryQueryText}>
            <Text style={styles.primaryQueryTitle}>
              電話與 LINE ID 查詢
            </Text>
            <Text style={styles.primaryQuerySubtitle}>
              查詢陌生來電或可疑帳號的風險
            </Text>
          </View>

          <View style={styles.primaryQueryArrow}>
            <Ionicons name="chevron-forward" size={24} color="#397bf2" />
          </View>
        </TouchableOpacity>

        <View style={[styles.sectionHeaderRow, styles.secondarySectionHeader]}>
          <Text style={styles.sectionTitle}>AI 輔助分析</Text>
          <Text style={styles.sectionHint}>訊息與圖片都能檢查</Text>
        </View>

        <View style={styles.quickGrid}>
          {secondaryActions.map((item) => (
            <TouchableOpacity
              key={item.title}
              style={styles.quickCard}
              onPress={() => item.route && router.push(item.route as never)}
              activeOpacity={0.84}
            >
              <View style={[styles.quickIconCircle, { backgroundColor: `${item.color}17` }]}>
                <Ionicons name={item.icon as any} size={34} color={item.color} />
              </View>

              <Text style={styles.quickTitle}>{item.title}</Text>
              <Text style={styles.quickSubtitle}>{item.subtitle}</Text>
            </TouchableOpacity>
          ))}
        </View>


        <View style={{ flexDirection: "row", gap: 10, marginBottom: 12 }}>
          <TouchableOpacity style={compactCard} onPress={openLineBot} activeOpacity={0.82}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Image source={require("@/assets/images/line.png")} style={{ width: 30, height: 30 }} resizeMode="contain" />
              <Ionicons name="chevron-forward" size={18} color="#477B62" />
            </View>
            <Text style={[styles.knowledgeTitle, { fontSize: 15 }]}>LINE 防詐助手</Text>
            <Text style={[styles.knowledgeText, { fontSize: 12 }]}>即時查詢與分析</Text>
          </TouchableOpacity>
          <TouchableOpacity style={compactCard} onPress={() => router.push("/caller-id" as never)} activeOpacity={0.82}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Ionicons name="shield-checkmark" size={30} color="#477B62" />
              <Ionicons name="chevron-forward" size={18} color="#477B62" />
            </View>
            <Text style={[styles.knowledgeTitle, { fontSize: 15 }]}>來電辨識防護</Text>
            <Text style={[styles.knowledgeText, { fontSize: 12 }]}>辨識可疑來電</Text>
          </TouchableOpacity>
        </View>
        <View style={[styles.knowledgeCard, { backgroundColor: "#E1F5E9", borderColor: "#B9E4C9", borderWidth: 1, marginBottom: 12, paddingVertical: 10 }]}>
          <View style={styles.knowledgeIconCircle}>
            <Ionicons name="scan-outline" size={28} color="#477B62" />
          </View>
          <View style={styles.knowledgeBody}>
            <Text style={styles.knowledgeTitle}>即時螢幕防護</Text>
            <Text style={styles.knowledgeText}>聊天訊息風險偵測</Text>
          </View>
          <Switch
            value={screenActive || showPicker}
            trackColor={{
              false: "#BFC8C5",
              true: "#34C759"
            }}
            onValueChange={(next) => {
              if (screenActive) {
                Alert.alert(
                  "停止防護",
                  "請透過 iOS 紅色錄製圖示停止螢幕共享。"
                );
                return;
              }

              if (!next) {
                setShowPicker(false);
                ScreenProtection?.setCloudSession("", 0).catch(() => {});
                return;
              }
              if (!ScreenProtection) return;
              Alert.alert("啟用即時螢幕防護", "同意將新增辨識文字傳送至 Render、Azure 及 Gemini 進行分析。展示請使用虛構訊息，避免私人資料。", [
                {text: "取消", style: "cancel"},
                {text: "同意並啟用", onPress: async () => {
                  try {
                    const device = await ScreenProtection.deviceCredential();
                    if (!device.key || !device.fingerprint) throw new Error("無法建立裝置憑證");
                    const res = await fetch("https://ai-shield-15cy.onrender.com/api/check/screen-session", {method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({deviceKey: device.key})});
                    if (res.status === 403) {
                      await ScreenProtection.setCloudSession("", 0);
                      Alert.alert("等待管理者核准", "請將裝置識別碼交給管理者。核准後重新開啟防護。", [{text:"關閉"}, {text:"複製裝置識別碼", onPress: () => ScreenProtection.copyApprovalID(device.fingerprint)}]);
                      return;
                    }
                    if (!res.ok || !(await res.json()).approved) throw new Error(`HTTP ${res.status}`);
                    if (!await ScreenProtection.setCloudSession("device." + device.key, 8640000000000000)) throw new Error("App Group unavailable");
                    await ScreenProtection.requestNotifications();
                    setShowPicker(true);
                  } catch (e) { Alert.alert("授權失敗", String(e)); }
                }}
              ]);
            }}
          />
        </View>

        {showPicker && ScreenBroadcastPicker && (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 12 }}>
            <Text>點擊右側開始或停止螢幕共享</Text>
            <ScreenBroadcastPicker style={{ width: 52, height: 44 }} />
          </View>
        )}
        <TouchableOpacity
          style={styles.knowledgeCard}
          onPress={() => router.navigate(APP_ROUTES.antiFraudInfo as never)}
          activeOpacity={0.82}
        >
          <View style={styles.knowledgeIconCircle}>
            <Ionicons
              name="chatbubble-ellipses"
              size={30}
              color="#06C755"
              />
          </View>

          <View style={styles.knowledgeBody}>
            <Text style={styles.knowledgeTitle}>防詐情報站</Text>
            <Text style={styles.knowledgeText}>
              認識最新消息、詐騙手法、防範技巧與法規
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={23} color="#6f8f82" />
        </TouchableOpacity>

        <View style={styles.advocacySection}>
          <View style={styles.advocacyHeader}>
            <View>
              <Text style={styles.advocacyTitle}>防詐宣導</Text>
              <Text style={styles.advocacySubtitle}>165 公開宣導圖</Text>
            </View>

            <View style={styles.sourceBadge}>
              <Text style={styles.sourceBadgeText}>165</Text>
            </View>
          </View>

          <View style={styles.advocacyImageCard}>
            <Image
              source={{ uri: policeAntiFraudImage }}
              style={styles.advocacyImage}
              resizeMode="contain"
            />
          </View>
        </View>

        <View style={styles.brandFooter}>
          <View style={styles.brandFooterLine} />
          <View style={styles.brandFooterMark}>
            <Ionicons name="shield-checkmark-outline" size={14} color="#6f86a5" />
          </View>
          <Text style={styles.brandFooterText}>@maipian.aishield</Text>
          <View style={styles.brandFooterLine} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

