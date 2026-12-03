import { IS_OFFLINE_MODE } from "../utils/apiConfig";
import { memberFetch } from "../utils/memberFetch";
import { API_BASE_URL } from "../utils/apiConfig";
import { Ionicons } from "@expo/vector-icons";
import { Text, TextInput } from "@/components/app-text";
import { router } from "expo-router";
import { useState, useEffect } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Alert,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { getCurrentUser } from "@/utils/auth";

const STORAGE_KEY_MESSAGE = "message_query_history";

type RiskLevel = "high" | "medium" | "low";

type AnalysisResult = {
  level: RiskLevel;
  score: number;
  message: string;
  status: string;
  reason: string;
  matchedKeywords: any[];
  isScam: boolean;
  urlRisk?: {
    hasGovernmentRecord?: boolean;
    governmentCount?: number;
  };
  urlIndexStale?: boolean;
};


const formatMatchedKeywords = (keywords: any[]) => {
  if (!Array.isArray(keywords)) {
    return "";
  }

  return keywords
    .map((item) => {
      if (typeof item === "string") {
        return item;
      }

      return item?.keyword || item?.reason || "";
    })
    .filter(Boolean)
    .join("、");
};
const riskStyleMap: Record<
  RiskLevel,
  {
    title: string;
    color: string;
    background: string;
    icon: keyof typeof Ionicons.glyphMap;
  }
> = {
  high: {
    title: "高風險訊息",
    color: "#dc2626",
    background: "#fee2e2",
    icon: "warning",
  },
  medium: {
    title: "中風險訊息",
    color: "#f59e0b",
    background: "#fef3c7",
    icon: "alert-circle",
  },
  low: {
    title: "低風險訊息",
    color: "#16a34a",
    background: "#dcfce7",
    icon: "shield-checkmark",
  },
};

export default function MessageQueryScreen() {
  const [messageText, setMessageText] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [records, setRecords] = useState<AnalysisResult[]>([]);

  // 載入持久化紀錄
  useEffect(() => {
    const loadRecords = async () => {
      try {
        const saved = (IS_OFFLINE_MODE ? null : await AsyncStorage.getItem(STORAGE_KEY_MESSAGE));
        if (saved) setRecords(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to load message query records", e);
      }
    };
    loadRecords();
  }, []);

  const handleAnalyze = async () => {
    const text = messageText.trim();

    if (text.length < 2) {
      Alert.alert("分析失敗", "請輸入要分析的訊息內容。");
      return;
    }

    try {
      setLoading(true);
      setResult(null);

      const API_URL =
        API_BASE_URL;

      const res = await fetch(`${API_URL}/api/check/analyze-message`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: text,
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();

      if (data.success === false) {
        throw new Error("分析服務暫時無法使用");
      }

      const apiLevel =
        data.detail?.level ??
        data.data?.level ??
        data.level;

      if (
        apiLevel !== "high" &&
        apiLevel !== "medium" &&
        apiLevel !== "low"
      ) {
        throw new Error("無法辨識風險等級");
      }

      const level: RiskLevel = apiLevel;

      const score =
        data.detail?.score ??
        data.data?.score ??
        data.score;

      if (
        typeof score !== "number" ||
        !Number.isFinite(score) ||
        score < 0 ||
        score > 100
      ) {
        throw new Error("風險分數格式錯誤");
      }

      const nextResult: AnalysisResult = {
        level,
        score,
        message:
          data.detail?.message ||
          data.data?.message ||
          data.message ||
          "分析完成。",
        status:
          level === "high"
            ? "請提高警覺並進一步查證"
            : level === "medium"
              ? "建議提高警覺"
              : "目前風險較低，不代表安全",
        reason:
          data.detail?.reason ||
          data.data?.reason ||
          data.reason ||
          "",
        matchedKeywords:
          data.detail?.matchedKeywords ||
          data.data?.matchedKeywords ||
          data.matchedKeywords ||
          [],
        urlRisk:
          data.detail?.urlRisk ??
          data.data?.urlRisk ??
          data.urlRisk,
        urlIndexStale:
          data.detail?.urlIndexStale ??
          data.data?.urlIndexStale ??
          data.urlIndexStale,
        isScam:
          data.isScam === true ||
          data.is_scam === true ||
          data.source === "database_found",
      };

      setResult(nextResult);
      
      const nextRecords = [nextResult, ...records.filter(r => r.message !== nextResult.message)].slice(0, 5);
      setRecords(nextRecords);
      if (!IS_OFFLINE_MODE) {
      await AsyncStorage.setItem(STORAGE_KEY_MESSAGE, JSON.stringify(nextRecords));
    }
    } catch (error) {
      console.log("訊息分析錯誤：", error);
      Alert.alert("連線錯誤", "無法連接到伺服器，請確認後端已啟動。");
    } finally {
      setLoading(false);
    }
  };

  const handleAddToBlacklist = async () => {
    if (IS_OFFLINE_MODE) {
      Alert.alert(
        "本機測試模式",
        "請透過電話或 LINE ID 查詢頁面新增黑名單。"
      );
      return;
    }

    if (!result) return;
    try {
      const user = await getCurrentUser();
      const userId = user?.user_id || user?.userId || null;
      const targetValue = messageText.slice(0, 50).trim();

      const res = await memberFetch(`${API_BASE_URL}/api/check/blacklist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          type: "LINE ID",
          value: targetValue,
          note: `可疑訊息：${result.message}`,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data.message || "加入黑名單失敗");
      }
      Alert.alert("加入成功", "已將此可疑關鍵字/特徵加入您的個人黑名單！");
    } catch (err: any) {
      Alert.alert("加入失敗", err.message || "無法加入黑名單");
    }
  };

  const handleShareReport = () => {
    if (!result) return;
    const summary = `【AI Shield 防詐警示】\n風險等級：${result.status}\n風險評分：${result.score}/100\n分析說明：${result.message}\n資料庫紀錄：${result.reason || "常見詐騙話術特徵"}`;
    Alert.alert("反詐警示說明", summary, [
      { text: "關閉", style: "cancel" },
      { text: "前往通報", onPress: () => router.push("/risk-query?type=phone" as never) },
    ]);
  };

  const currentStyle = result ? riskStyleMap[result.level] : null;
  const safeScore = result ? Math.min(100, Math.max(0, result.score)) : 0;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
            <Ionicons name="chevron-back" size={30} color="#111827" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>訊息分析</Text>

          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>請貼上可疑訊息</Text>

          <TextInput
            value={messageText}
            onChangeText={setMessageText}
            placeholder="例如：加入投資群組，保證獲利，穩賺不賠..."
            placeholderTextColor="#9ca3af"
            multiline
            style={styles.textArea}
          />

          <TouchableOpacity
            style={[styles.analyzeButton, loading && styles.analyzeButtonDisabled]}
            onPress={handleAnalyze}
            disabled={loading}
          >
            <Text style={styles.analyzeButtonText}>
              {loading ? "分析中..." : "開始分析"}
            </Text>
          </TouchableOpacity>
        </View>

        {result && currentStyle && (
          <View style={[styles.resultCard, { backgroundColor: currentStyle.background }]}>
            <View style={styles.resultHeader}>
              <Ionicons name={currentStyle.icon} size={40} color={currentStyle.color} />

              <View style={styles.resultTitleGroup}>
                <Text style={[styles.resultTitle, { color: currentStyle.color }]}>
                  {currentStyle.title}
                </Text>
                <Text style={styles.resultStatus}>狀態：{result.status}</Text>
              </View>
            </View>

            <View style={styles.scoreBox}>
              <View style={styles.scoreRow}>
                <Text style={styles.scoreLabel}>風險分數</Text>
                <Text style={[styles.scoreValue, { color: currentStyle.color }]}>
                  {safeScore}/100
                </Text>
              </View>

              <View style={styles.scoreTrack}>
                <View
                  style={[
                    styles.scoreFill,
                    {
                      width: `${safeScore}%`,
                      backgroundColor: currentStyle.color,
                    },
                  ]}
                />
              </View>
            </View>

            <View style={styles.infoBox}>
              <Text style={styles.infoTitle}>分析結果</Text>
              <Text style={styles.infoText}>{result.message}</Text>

              {result.matchedKeywords.length > 0 && (
                <>
                  <Text style={styles.infoTitle}>命中關鍵字／網址</Text>
                  <Text style={styles.infoText}>
                    {formatMatchedKeywords(result.matchedKeywords)}
                  </Text>
                </>
              )}

              {result.urlRisk?.hasGovernmentRecord && (
                <>
                  <Text style={styles.infoTitle}>資料來源</Text>
                  <Text style={styles.infoText}>
                    內政部警政署165反詐騙諮詢專線
                  </Text>
                  <Text style={styles.infoText}>
                    曾列入政府涉詐網站公告，不代表網站目前仍在運作。
                  </Text>
                </>
              )}

              {result.urlIndexStale && (
                <>
                  <Text style={styles.infoTitle}>資料更新提醒</Text>
                  <Text style={styles.infoText}>
                    目前使用既有網址索引，資料可能尚未更新。
                  </Text>
                </>
              )}

              <Text style={styles.infoTitle}>資料庫紀錄</Text>
              <Text style={styles.infoText}>
                {result.reason || "目前查無相關風險紀錄，不代表安全。"}
              </Text>
            </View>

            {/* 🛡️ 行動與防護快捷操作列已移除 */}
          </View>
        )}

        <View style={styles.historyCard}>
          <Text style={styles.historyTitle}>近期分析紀錄</Text>

          {records.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="document-text-outline" size={32} color="#9ca3af" />
              <Text style={styles.emptyText}>尚無分析紀錄</Text>
            </View>
          ) : (
            records.map((item, index) => {
              const itemStyle = riskStyleMap[item.level];

              return (
                <TouchableOpacity
                  key={`${item.status}-${index}`}
                  style={styles.recordRow}
                  onPress={() => setResult(item)}
                >
                  <Ionicons name={itemStyle.icon} size={22} color={itemStyle.color} />

                  <View style={styles.recordContent}>
                    <Text style={styles.recordTitle}>{itemStyle.title}</Text>
                    <Text style={styles.recordText} numberOfLines={1}>
                      {item.message}
                    </Text>
                  </View>

                  <Text style={[styles.recordScore, { color: itemStyle.color }]}>
                    {item.score}
                  </Text>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#f8fbff",
  },
  container: {
    paddingHorizontal: 18,
    paddingBottom: 40,
  },
  header: {
    height: 68,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButton: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: "#111827",
  },
  headerSpacer: {
    width: 46,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
  },
  label: {
    fontSize: 16,
    fontWeight: "800",
    color: "#111827",
    marginBottom: 12,
  },
  textArea: {
    minHeight: 150,
    borderWidth: 1,
    borderColor: "#d8e4f4",
    borderRadius: 16,
    padding: 14,
    fontSize: 15,
    color: "#111827",
    textAlignVertical: "top",
    backgroundColor: "#ffffff",
    outlineStyle: "none" as any,
  },
  analyzeButton: {
    height: 54,
    borderRadius: 15,
    backgroundColor: "#397bf2",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  analyzeButtonDisabled: {
    opacity: 0.6,
  },
  analyzeButtonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "900",
  },
  resultCard: {
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
  },
  resultHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 16,
  },
  resultTitleGroup: {
    flex: 1,
  },
  resultTitle: {
    fontSize: 22,
    fontWeight: "900",
  },
  resultStatus: {
    marginTop: 4,
    color: "#4b5563",
    fontSize: 13,
    fontWeight: "700",
  },
  scoreBox: {
    backgroundColor: "rgba(255,255,255,0.75)",
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  scoreRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  scoreLabel: {
    color: "#374151",
    fontSize: 14,
    fontWeight: "800",
  },
  scoreValue: {
    fontSize: 14,
    fontWeight: "900",
  },
  scoreTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: "#e5e7eb",
    overflow: "hidden",
  },
  scoreFill: {
    height: "100%",
    borderRadius: 4,
  },
  infoBox: {
    backgroundColor: "rgba(255,255,255,0.75)",
    borderRadius: 14,
    padding: 14,
  },
  infoTitle: {
    color: "#111827",
    fontSize: 14,
    fontWeight: "900",
    marginTop: 8,
    marginBottom: 6,
  },
  infoText: {
    color: "#4b5563",
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 20,
  },
  historyCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
  },
  historyTitle: {
    color: "#111827",
    fontSize: 17,
    fontWeight: "900",
    marginBottom: 12,
  },
  emptyBox: {
    alignItems: "center",
    paddingVertical: 28,
  },
  emptyText: {
    color: "#9ca3af",
    fontSize: 14,
    fontWeight: "700",
    marginTop: 8,
  },
  recordRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#eef2f7",
    gap: 10,
  },
  recordContent: {
    flex: 1,
  },
  recordTitle: {
    color: "#111827",
    fontSize: 14,
    fontWeight: "900",
  },
  recordText: {
    color: "#6b7280",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 3,
  },
  recordScore: {
    fontSize: 14,
    fontWeight: "900",
  },
});



