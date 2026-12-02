import {
  acquireCallerSync,
  releaseCallerSync,
  invalidateCallerVersion
} from "../utils/callerAutoSync";
import { IS_OFFLINE_MODE } from "../utils/apiConfig";

import { Ionicons } from "@expo/vector-icons";
import { useRouter, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import CallerIDModule from "../modules/caller-id/src/CallerIDModule";

export default function CallerIDScreen() {
  const router = useRouter();

  const [status, setStatus] = useState("unknown");
  const [total, setTotal] = useState(0);
  const [updatedAt, setUpdatedAt] = useState("");
  const [loading, setLoading] = useState(false);
  const [groupReady, setGroupReady] = useState(false);
  const [message, setMessage] = useState("正在檢查來電辨識狀態");

  const refreshStatus = useCallback(async () => {
    if (Platform.OS !== "ios" || !CallerIDModule) {
      setMessage("目前僅支援已安裝原生模組的 iPhone");
      return;
    }

    setLoading(true);

    try {
      const ready = await CallerIDModule.checkAppGroup();
      setGroupReady(ready);

      const currentStatus = await CallerIDModule.getStatus();
      setStatus(currentStatus);

      if (ready) {
        const info = await CallerIDModule.getListInfo();
        setTotal(info.total);
        setUpdatedAt(info.updatedAt);
      }

      setMessage(
        !ready
          ? "無法存取共享容器"
          : currentStatus === "enabled"
          ? "來電辨識已啟用，請確認名單已同步及載入"
          : currentStatus === "disabled"
          ? "請至 iPhone 設定啟用來電辨識"
          : "目前無法確認來電辨識狀態"
      );
    } catch (error) {
      setStatus("unknown");
      setMessage(
        error instanceof Error ? error.message : "狀態讀取失敗"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshStatus();

      const subscription = AppState.addEventListener(
        "change",
        (state) => {
          if (state === "active") {
            void refreshStatus();
          }
        }
      );

      return () => subscription.remove();
    }, [refreshStatus])
  );

  const downloadCallerList = async (
    apiKey: string,
    testPhone?: string
  ) => {
    if (IS_OFFLINE_MODE) {
      Alert.alert(
        "本機測試模式",
        "雲端來電名單同步暫時停用，原有名單不會被修改。"
      );
      return;
    }

    const native = CallerIDModule;

    if (Platform.OS !== "ios" || !native) {
      Alert.alert("不支援", "請使用 iPhone 原生版本。");
      return;
    }

    if (!acquireCallerSync()) {
      Alert.alert("同步中", "請等待目前同步完成");
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);

    let saved = false;

    setLoading(true);
    setMessage("正在連接雲端伺服器，請稍候...");

    try {
      const ready = await native.checkAppGroup();
      setGroupReady(ready);

      if (!ready) {
        throw new Error("無法存取共享容器");
      }

      const response = await fetch(
        "https://ai-shield-caller-id.onrender.com/api/caller-id/list",
        {
          method: "GET",
          headers: {
            "x-caller-id-key": apiKey.trim(),
          },
          signal: controller.signal,
        }
      );

      if (response.status === 401 || response.status === 403) {
        throw new Error("同步授權金鑰錯誤");
      }

      if (!response.ok) {
        throw new Error("雲端伺服器錯誤：" + response.status);
      }

      const result = await response.json();

      if (
        result.success !== true ||
        !Array.isArray(result.data) ||
        result.total !== result.data.length ||
        !result.data.every(
          (item: any) =>
            Number.isSafeInteger(item.phoneNumber) &&
            item.phoneNumber > 0 &&
            typeof item.label === "string" &&
            item.label.trim().length > 0
        )
      ) {
        throw new Error("電話名單格式錯誤");
      }

      if (testPhone) {
        const phoneNumber = Number(
          "886" + testPhone.slice(1)
        );

        if (result.data.some(
          (item: any) => item.phoneNumber === phoneNumber
        )) {
          throw new Error("此電話已存在正式名單，請更換測試號碼");
        }

        result.data.push({
          phoneNumber,
          label: "AI Shield－測試來電",
        });

        result.total = result.data.length;
      }

      await invalidateCallerVersion();

      const info = await native.saveCallerList(
        JSON.stringify(result)
      );

      saved = true;
      setTotal(info.total);
      setUpdatedAt(info.updatedAt);

      const currentStatus = await native.getStatus();
      setStatus(currentStatus);

      if (currentStatus === "enabled") {
        await native.reloadExtension();

        setMessage("同步成功，已更新來電辨識名單");

        Alert.alert(
          "同步成功",
          "已載入 " + info.total + " 筆電話名單。"
        );
      } else {
        setMessage("名單已儲存，請啟用來電辨識");

        Alert.alert(
          "下載成功",
          "已儲存 " + info.total +
          " 筆電話名單，請至 iPhone 設定啟用來電辨識。"
        );
      }

    } catch (error) {
      const detail =
        error instanceof Error
          ? error.message
          : "請稍後再試";

      setMessage(
        saved ? "名單已儲存，但尚未完成載入" : "同步失敗"
      );

      Alert.alert(
        saved ? "載入失敗" : "同步失敗",
        detail
      );
    } finally {
      clearTimeout(timer);
      releaseCallerSync();
      setLoading(false);
    }
  };

  const syncCallerList = async () => {
    const apiKey =
      process.env.EXPO_PUBLIC_CALLER_ID_API_KEY;

    if (!apiKey?.trim()) {
      Alert.alert(
        "設定錯誤",
        "尚未設定同步授權金鑰"
      );
      return;
    }

    await downloadCallerList(apiKey);
  };

  const updateLocalTest = async (phone?: string) => {
    const native = CallerIDModule as any;
    if (!native || !acquireCallerSync()) return;
    setLoading(true);
    try {
      await native.setDemoPhone(phone ? Number("886" + phone.slice(1)) : 0);
      if (await native.getStatus() === "enabled") {
        await native.reloadExtension();
        Alert.alert("完成", phone ? "測試來電已載入" : "測試電話已清除");
      } else {
        Alert.alert("已儲存", "請先在 iPhone 設定啟用來電辨識");
      }
    } catch (e) { Alert.alert("更新失敗", String(e)); }
    finally { releaseCallerSync(); setLoading(false); }
  };

  const addTestPhone = () => {
    if (Platform.OS !== "ios" || !CallerIDModule) {
      Alert.alert("不支援", "請使用 iPhone 原生版本。");
      return;
    }

    Alert.prompt(
      "來電辨識測試",
      "請輸入經本人同意的台灣手機號碼",
      [
        { text: "取消", style: "cancel" },
        {
          text: "加入測試電話",
          onPress: (value?: string) => {
            let phone = String(value || "")
              .normalize("NFKC")
              .replace(/[^0-9]/g, "");

            if (phone.startsWith("886")) {
              phone = "0" + phone.slice(3);
            }

            if (
              phone.length !== 10 ||
              !phone.startsWith("09")
            ) {
              Alert.alert(
                "格式錯誤",
                "請輸入09開頭的10碼手機號碼"
              );
              return;
            }

            void updateLocalTest(phone);
          },
        },
      ],
      "plain-text",
      "",
      "phone-pad"
    );
  };

  const reloadCallerList = async () => {
    if (
      Platform.OS !== "ios" ||
      !CallerIDModule ||
      !groupReady ||
      !updatedAt
    ) {
      Alert.alert("尚未同步", "請先下載電話名單。");
      return;
    }

    setLoading(true);

    if (!acquireCallerSync()) {
      setLoading(false);
      Alert.alert("同步中", "請等待目前同步完成");
      return;
    }

    try {
      await CallerIDModule.reloadExtension();
      Alert.alert("更新成功", "已重新載入來電辨識名單。");
    } catch (error) {
      Alert.alert(
        "更新失敗",
        error instanceof Error ? error.message : "請確認系統設定"
      );
    } finally {
      releaseCallerSync();
      setLoading(false);
    }
  };

  const openSettings = async () => {
    try {
      await Linking.openSettings();
    } catch {
      Alert.alert("請手動開啟 iPhone 設定");
    }
  };

  const enabled = status === "enabled";

  const statusText =
    status === "enabled"
      ? "已啟用"
      : status === "disabled"
      ? "尚未啟用"
      : "尚未確認";

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons
            name="chevron-back"
            size={26}
            color="#172033"
          />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>來電辨識設定</Text>

        <TouchableOpacity onPress={refreshStatus}>
          <Ionicons
            name="refresh-outline"
            size={25}
            color="#477B62"
          />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Ionicons
            name={enabled ? "shield-checkmark" : "shield-outline"}
            size={64}
            color="#477B62"
          />

          <Text style={styles.heroTitle}>
            {enabled ? "來電辨識已啟用" : "來電辨識防護"}
          </Text>

          <Text style={styles.heroSubtitle}>
            協助辨識疑似詐騙、騷擾及推銷電話
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.infoRow}>
            <Ionicons
              name="call-outline"
              size={23}
              color="#477B62"
            />
            <Text style={styles.infoLabel}>來電辨識狀態</Text>
            <Text style={styles.infoValue}>{statusText}</Text>
          </View>

          <View style={styles.infoRow}>
            <Ionicons
              name="server-outline"
              size={23}
              color="#477B62"
            />
            <Text style={styles.infoLabel}>已儲存電話名單</Text>
            <Text style={styles.infoValue}>
              {total.toLocaleString()} 筆
            </Text>
          </View>

          <View style={styles.infoRow}>
            <Ionicons
              name="time-outline"
              size={23}
              color="#477B62"
            />
            <Text style={styles.infoLabel}>名單更新時間</Text>
            <Text style={styles.dateText}>
              {updatedAt
                ? new Date(updatedAt).toLocaleString("zh-TW")
                : "尚未同步"}
            </Text>
          </View>

          <View style={styles.lastRow}>
            <Ionicons
              name="folder-outline"
              size={23}
              color="#477B62"
            />
            <Text style={styles.infoLabel}>共享容器</Text>
            <Text style={styles.infoValue}>
              {groupReady ? "可存取" : "尚未確認"}
            </Text>
          </View>
        </View>

        <View style={styles.messageCard}>
          {loading && <ActivityIndicator color="#477B62" />}
          <Text style={styles.message}>{message}</Text>
        </View>

        <TouchableOpacity
          style={styles.primaryButton}
          onPress={syncCallerList}
          disabled={loading}
        >
          <Ionicons name="sync" size={22} color="#fff" />
          <Text style={styles.primaryButtonText}>
            立即同步電話名單
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={reloadCallerList}
          disabled={loading}
        >
          <Ionicons
            name="refresh-outline"
            size={22}
            color="#477B62"
          />
          <Text style={styles.secondaryButtonText}>
            重新載入辨識名單
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={openSettings}
        >
          <Ionicons
            name="settings-outline"
            size={22}
            color="#477B62"
          />
          <Text style={styles.secondaryButtonText}>
            開啟 APP 系統設定
          </Text>
        </TouchableOpacity>

        {(
          <View style={styles.guide}>
            <Text style={styles.guideTitle}>
              來電辨識測試
            </Text>

            <Text style={styles.guideText}>
              僅供專題測試，不會修改雲端資料庫。
            </Text>

            <TouchableOpacity
              style={styles.primaryButton}
              onPress={addTestPhone}
              disabled={loading}
            >
              <Text style={styles.primaryButtonText}>
                加入測試電話
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={() => void updateLocalTest()}
              disabled={loading}
            >
              <Text style={styles.secondaryButtonText}>
                清除測試電話並恢復正式名單
              </Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.guide}>
          <Text style={styles.guideTitle}>
            接到可疑的陌生電話？
          </Text>

          <Text style={styles.guideText}>
            即使電話不在辨識名單中，也可以主動查詢，
            或提供對方的話術讓 AI 協助分析。
          </Text>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() => router.push("/risk-query")}
          >
            <Ionicons
              name="call-outline"
              size={22}
              color="#477B62"
            />
            <Text style={styles.secondaryButtonText}>
              查詢可疑電話號碼
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.primaryButton}
            onPress={() => router.push("/(tabs)/chat")}
          >
            <Ionicons
              name="chatbubble-ellipses-outline"
              size={22}
              color="#fff"
            />
            <Text style={styles.primaryButtonText}>
              AI 來電話術分析
            </Text>
          </TouchableOpacity>

          <Text style={styles.guideText}>
            請自行輸入或描述對方的通話內容，
            本功能不會自動監聽或錄製電話。
          </Text>
        </View>

        <View style={styles.guide}>
          <Text style={styles.guideTitle}>
            親友守護
          </Text>

          <Text style={styles.guideText}>
            透過 LINE 官方帳號建立親友配對。
            當提交的圖片被 AI 判定為高風險時，
            系統可通知已同意接收提醒的親友。
          </Text>

          <TouchableOpacity
            style={styles.primaryButton}
            onPress={async () => {
              try {
                await Linking.openURL(
                  "https://lin.ee/u1DovSF"
                );
              } catch {
                Alert.alert(
                  "無法開啟 LINE",
                  "請稍後再試，或搜尋麥騙 AI Shield 官方帳號。"
                );
              }
            }}
          >
            <Ionicons
              name="people-outline"
              size={22}
              color="#fff"
            />
            <Text style={styles.primaryButtonText}>
              前往 LINE 設定親友守護
            </Text>
          </TouchableOpacity>

          <Text style={styles.guideText}>
            1. 加入 LINE 官方帳號，輸入「建立守護」。
          </Text>

          <Text style={styles.guideText}>
            2. 閱讀分享說明後，輸入「同意建立守護」取得配對碼。
          </Text>

          <Text style={styles.guideText}>
            3. 親友輸入「同意守護」及六位數配對碼，取得確認碼。
          </Text>

          <Text style={styles.guideText}>
            4. 原使用者輸入「確認守護」及親友提供的確認碼，完成配對。
          </Text>

          <Text style={styles.guideText}>
            5. 雙方皆可輸入「守護狀態」查詢，或輸入「解除守護」停止通知。
          </Text>

          <Text style={styles.warning}>
            目前為展示版，服務重啟後需重新配對。
            不會自動監聽電話或分享私人聊天內容。
          </Text>
        </View>

        <View style={styles.guide}>
          <Text style={styles.guideTitle}>使用說明</Text>

          <Text style={styles.guideText}>
            1. 開啟 iPhone 設定。
          </Text>

          <Text style={styles.guideText}>
            2. 進入「App」→「電話」→「來電阻擋與辨識」。
          </Text>

          <Text style={styles.guideText}>
            3. 啟用麥騙 AI Shield 來電辨識功能。
          </Text>

          <Text style={styles.guideText}>
            4. 返回 APP 並同步電話名單。
          </Text>

          <Text style={styles.warning}>
            注意：未被標記的電話不代表安全，請勿僅依賴來電辨識結果判斷。
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#f7faff",
  },
  header: {
    height: 60,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#172033",
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  hero: {
    backgroundColor: "#E1F5E9",
    borderRadius: 22,
    alignItems: "center",
    padding: 25,
    marginBottom: 16,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#28664f",
    marginTop: 12,
  },
  heroSubtitle: {
    fontSize: 12,
    color: "#637a71",
    marginTop: 8,
    textAlign: "center",
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 18,
    paddingHorizontal: 15,
    marginBottom: 14,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 65,
    borderBottomWidth: 1,
    borderBottomColor: "#edf1f6",
    gap: 10,
  },
  lastRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 65,
    gap: 10,
  },
  infoLabel: {
    flex: 1,
    color: "#334155",
    fontSize: 14,
    fontWeight: "600",
  },
  infoValue: {
    color: "#28664f",
    fontSize: 14,
    fontWeight: "800",
  },
  dateText: {
    maxWidth: 135,
    fontSize: 11,
    color: "#637a71",
    textAlign: "right",
  },
  messageCard: {
    backgroundColor: "#eef8f4",
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  message: {
    color: "#477B62",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 20,
  },
  primaryButton: {
    backgroundColor: "#477B62",
    borderRadius: 14,
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    marginBottom: 12,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "800",
  },
  secondaryButton: {
    backgroundColor: "#ffffff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#d5e9df",
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    marginBottom: 12,
  },
  secondaryButtonText: {
    color: "#477B62",
    fontSize: 14,
    fontWeight: "700",
  },
  guide: {
    backgroundColor: "#ffffff",
    borderRadius: 18,
    padding: 16,
    marginTop: 4,
  },
  guideTitle: {
    color: "#172033",
    fontSize: 16,
    fontWeight: "800",
    marginBottom: 10,
  },
  guideText: {
    fontSize: 13,
    color: "#607697",
    lineHeight: 25,
  },
  warning: {
    color: "#a16a27",
    fontSize: 12,
    lineHeight: 20,
    marginTop: 12,
  },
});
