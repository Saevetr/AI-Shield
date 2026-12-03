import { offlineAuthHeaders } from "../../utils/offlineSession";
import { IS_OFFLINE_MODE } from "../../utils/apiConfig";
import { API_BASE_URL } from "../../utils/apiConfig";
import { Ionicons } from "@expo/vector-icons";
import { Text, TextInput } from "@/components/app-text";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from 'react-native-markdown-display';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";

// 動態安全載入語音辨識模組（若在 Expo Go 缺少原生連線時不導致閃退）
let NativeSpeechModule: any = null;
try {
  // Expo Go may not include this native module, so it is loaded defensively.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const speechModule = require("expo-speech-recognition");
  if (speechModule && speechModule.ExpoSpeechRecognitionModule) {
    NativeSpeechModule = speechModule.ExpoSpeechRecognitionModule;
  }
} catch {
  NativeSpeechModule = null;
}

// 常用可疑通話語音範例
const VOICE_PRESETS = [
  {
    title: "假檢警：帳戶洗錢配合監管",
    text: "我是台北地檢署陳檢察官，你的帳戶涉及重大洗錢案已被凍結，請立刻至最近的 ATM 配合操作進行資金監管，不可告訴任何人！",
  },
  {
    title: "解除分期付款：電商重複扣款",
    text: "您好，這裡是博客來客服，因系統失誤將您的訂單設為 12 期重複扣款，稍後銀行專員會致電協助您至網銀解除設定。",
  },
  {
    title: "AI 聲音複製：親友求急借錢",
    text: "爸，是我！我跟朋友出車禍了，對方要我馬上賠五萬塊私下和解不然要報警，我把帳號傳給你，趕快匯過來救我！",
  },
];

type ChatMessage = {
  id: string;
  sender: "user" | "ai";
  type: "text" | "image" | "audio";
  text?: string;
  uri?: string;
  audioName?: string;
  psychologyAnalysis?: boolean;
};

type PsychologySignal = { label: string; score: number };
type PsychologyReport = {
  quote?: string;
  alert?: string;
  signals?: PsychologySignal[];
  summary?: string;
};

const parsePsychologyReport = (text = ""): PsychologyReport => {
  try {
    const jsonText = text.match(/\{[\s\S]*\}/)?.[0];
    if (jsonText) {
      const parsed = JSON.parse(jsonText);
      return {
        quote: typeof parsed.quote === "string" ? parsed.quote : undefined,
        alert: typeof parsed.alert === "string" ? parsed.alert : undefined,
        summary: typeof parsed.summary === "string" ? parsed.summary : undefined,
        signals: Array.isArray(parsed.signals)
          ? parsed.signals
              .filter((signal: any) => typeof signal?.label === "string" && Number.isFinite(Number(signal?.score)))
              .map((signal: any) => ({ label: signal.label, score: Math.max(0, Math.min(100, Math.round(Number(signal.score)))) }))
              .slice(0, 4)
          : undefined,
      };
    }
  } catch {}
  return { summary: text.trim() };
};

const STORAGE_KEY = "ai_chat_history_v1";

const WELCOME_MESSAGE: ChatMessage = {
  id: "welcome",
  sender: "ai",
  type: "text",
  text: "你好！我是 AI 防詐多模態專家。你可以傳送可疑文字、聊天截圖或按住麥克風進行「即時語音轉文字辨識」，我會為你即時辨識潛在詐騙與合成語音（Deepfake）特徵。",
};

const API_URL =
  API_BASE_URL;
const BACKEND_URL = `${API_URL}/api/analyze-scam`;

export default function ChatScreen() {
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [showFallbackModal, setShowFallbackModal] = useState(false);
  const [analysisStage, setAnalysisStage] = useState(0);
  const [analysisFile, setAnalysisFile] = useState<string | null>(null);
  const [analysisImagePreview, setAnalysisImagePreview] = useState<string | null>(null);

  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const transcriptRef = useRef("");
  const recognitionActiveRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const webRecRef = useRef<any>(null);

  // 1. 本地載入歷史對話紀錄，避免跳轉後遺失
  useEffect(() => {
    let isMounted = true;
    const loadCachedChat = async () => {
      try {
        const cached = (IS_OFFLINE_MODE ? null : await AsyncStorage.getItem(STORAGE_KEY));
        if (cached && isMounted) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setMessages(parsed);
          }
        }
      } catch {
        // ignore
      }
    };
    loadCachedChat();
    return () => {
      isMounted = false;
    };
  }, []);

  const saveMessages = useCallback(
    (next: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => {
      setMessages((prev) => {
        const updated = typeof next === "function" ? next(prev) : next;
        if (!IS_OFFLINE_MODE) {
          AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated)).catch(() => {});
        }
        return updated;
      });
    },
    []
  );

  const persistChatImage = async (uri: string) => {
    const directory = FileSystem.documentDirectory;
    if (!directory || uri.startsWith(directory)) return uri;

    const extension = uri.split("?")[0].split(".").pop()?.toLowerCase();
    const safeExtension = extension && /^[a-z0-9]{1,5}$/.test(extension) ? extension : "jpg";
    const destination = `${directory}chat-image-${Date.now()}.${safeExtension}`;
    try {
      await FileSystem.copyAsync({ from: uri, to: destination });
      return destination;
    } catch (error) {
      console.warn("Unable to copy selected chat image to persistent storage:", error);
      return uri;
    }
  };

  // 2. 註冊原生語音轉文字監聽事件
  useEffect(() => {
    if (!NativeSpeechModule?.addListener) return;

    let subStart: any;
    let subResult: any;
    let subEnd: any;
    let subError: any;

    try {
      subStart = NativeSpeechModule.addListener("start", () => {
        setIsRecording(true);
      });

      subResult = NativeSpeechModule.addListener("result", (event: any) => {
        const recognized = event.results
          ?.map((result: { transcript?: string }) => result.transcript || "")
          .filter(Boolean)
          .join(" ")
          .trim();
        if (recognized) {
          transcriptRef.current = recognized;
          setLiveTranscript(recognized);
          setMessage(recognized);
        }
      });

      subEnd = NativeSpeechModule.addListener("end", () => {
        recognitionActiveRef.current = false;
        setIsRecording(false);
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
      });

      subError = NativeSpeechModule.addListener("error", (event: any) => {
        console.warn("Speech recognition error:", event);
        recognitionActiveRef.current = false;
        setIsRecording(false);
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }

        if (!stopRequestedRef.current) {
          Alert.alert(
            "語音辨識無法使用",
            event?.message || "請確認網路、麥克風權限與裝置的語音辨識服務後再試一次。"
          );
        }
      });
    } catch (e) {
      console.warn("Failed to attach native speech listener:", e);
    }

    return () => {
      subStart?.remove?.();
      subResult?.remove?.();
      subEnd?.remove?.();
      subError?.remove?.();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      try {
        NativeSpeechModule?.abort?.();
      } catch {}
    };
  }, []);

  // 清空對話功能
  const handleClearHistory = () => {
    Alert.alert("清空對話", "確定要清空所有的防詐對話與分析報告嗎？", [
      { text: "取消", style: "cancel" },
      {
        text: "確定清空",
        style: "destructive",
        onPress: async () => {
          if (!IS_OFFLINE_MODE) {
            await AsyncStorage.removeItem(STORAGE_KEY);
          }
          const persistentImages = messages
            .filter((item) => item.type === "image" && item.uri?.includes("/chat-image-"))
            .map((item) => item.uri as string);
          await Promise.all(
            persistentImages.map((uri) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {}))
          );
          setMessages([WELCOME_MESSAGE]);
          setSelectedImage(null);
          setMessage("");
          setLiveTranscript("");
        },
      },
    ]);
  };

  // 串接相簿選取圖片
  const handleAttachImage = async () => {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permissionResult.granted) {
      Alert.alert("需要權限", "請允許相簿權限後再上傳圖片");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: true,
      mediaTypes: ["images"],
      quality: 0.85,
    });

    if (!result.canceled) {
      setSelectedImage(await persistChatImage(result.assets[0].uri));
    }
  };

  // 🎙️ 啟動「即時語音轉文字」辨識
  const resetRecognitionState = () => {
    recognitionActiveRef.current = false;
    setIsRecording(false);
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  };

  const startVoiceRecognition = async () => {
    if (isLoading || recognitionActiveRef.current) return;
    recognitionActiveRef.current = true;
    stopRequestedRef.current = false;
    transcriptRef.current = "";
    setLiveTranscript("");
    setIsRecording(true);
    setRecordingSeconds(0);

    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    recordingTimerRef.current = setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);

    if (NativeSpeechModule) {
      try {
        const perm = await NativeSpeechModule.requestPermissionsAsync();
        if (!perm?.granted) {
          Alert.alert("需要權限", "請允許語音辨識與麥克風權限以進行即時轉文字。");
          resetRecognitionState();
          return;
        }
        NativeSpeechModule.start({
          lang: "zh-TW",
          interimResults: true,
          continuous: true,
          addsPunctuation: true,
        });
        return;
      } catch (err) {
        console.warn("Native speech start error:", err);
      }
    }

    if (Platform.OS === "web" && typeof window !== "undefined") {
      const SpeechRec =
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = "zh-TW";
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (event: any) => {
            let recognized = "";
            for (let i = 0; i < event.results.length; i++) {
              recognized += event.results[i][0].transcript;
            }
            transcriptRef.current = recognized.trim();
            setLiveTranscript(recognized);
            setMessage(recognized);
          };
          rec.onerror = (e: any) => {
            console.warn("Web speech error:", e);
          };
          rec.onend = () => {
            resetRecognitionState();
          };
          rec.start();
          webRecRef.current = rec;
          return;
        } catch (err) {
          console.warn("Web speech start error:", err);
        }
      }
    }

    resetRecognitionState();
    setShowFallbackModal(true);
  };

  // 🎙️ 停止語音轉文字辨識，並將文字直接送交 AI 分析
  const stopVoiceRecognition = async () => {
    if (!recognitionActiveRef.current || stopRequestedRef.current) return;
    stopRequestedRef.current = true;

    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    if (NativeSpeechModule) {
      try {
        NativeSpeechModule.stop();
      } catch {
        resetRecognitionState();
      }
    }

    if (webRecRef.current) {
      try {
        webRecRef.current.stop();
        webRecRef.current = null;
      } catch {}
    }

    setTimeout(() => {
      const textToSend = transcriptRef.current.trim();
      stopRequestedRef.current = false;
      if (textToSend) {
        sendTranscribedText(textToSend);
      } else {
        Alert.alert("沒有辨識到語音", "請靠近麥克風再說一次，或確認裝置已啟用語音辨識服務。");
      }
    }, 350);
  };

  // 🚀 發送即時語音轉出的文字送交後端進行深度防詐分析
  const sendTranscribedText = async (transcribedText: string) => {
    if (IS_OFFLINE_MODE) {
      try {
        await offlineAuthHeaders();
      } catch {
        Alert.alert("請重新登入", "本機會員登入已失效");
        return;
      }
    }

    if (!transcribedText.trim()) return;

    const timestamp = Date.now().toString();
    const duration = Math.max(1, recordingSeconds || 1);
    const userAudioMsg: ChatMessage = {
      id: `user-audio-${timestamp}`,
      sender: "user",
      type: "audio",
      text: transcribedText,
      audioName: `即時語音轉文字 (${duration}s)`,
    };

    saveMessages((current) => [...current, userAudioMsg]);
    setMessage("");
    setLiveTranscript("");
    setIsLoading(true);

    try {
      const response = await fetch(BACKEND_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(await offlineAuthHeaders())
        },
        redirect: "error",
        body: JSON.stringify({
          text: `[🎙️ 來電/對話語音即時轉文字內容]: "${transcribedText}"\n請扮演台灣專業防詐專家，針對上述對話語音內容進行深度詐騙意圖、情緒壓迫特徵辨識，評估詐騙風險指數 (0-100%)，並給出核心警告原因與具體防範處置建議。`,
        }),
      });

      const result = await response.json();
      if (result.success && result.data?.analysisReport) {
        saveMessages((current) => [
          ...current,
          {
            id: `ai-${Date.now()}`,
            sender: "ai",
            type: "text",
            text: result.data.analysisReport,
          },
        ]);
      } else {
        throw new Error(result.message || "語音文字分析失敗");
      }
    } catch (err: any) {
      console.error("Voice scam analysis error:", err);
      Alert.alert("分析失敗", err.message || "無法連線伺服器進行語音分析");
    } finally {
      setIsLoading(false);
    }
  };

  // 🚀 核心：發送文字與圖片分析
  const handleSend = async () => {
    if (IS_OFFLINE_MODE) {
      try {
        await offlineAuthHeaders();
      } catch {
        Alert.alert("請重新登入", "本機會員登入已失效");
        return;
      }
    }

    const trimmedMessage = message.trim();

    if (!trimmedMessage && !selectedImage) return;

    const timestamp = Date.now().toString();
    const newMessages: ChatMessage[] = [];

    if (selectedImage) {
      newMessages.push({
        id: `user-img-${timestamp}`,
        sender: "user",
        type: "image",
        uri: selectedImage,
      });
    }

    if (trimmedMessage) {
      newMessages.push({
        id: `user-txt-${timestamp}`,
        sender: "user",
        type: "text",
        text: trimmedMessage,
      });
    }

    saveMessages((current) => [...current, ...newMessages]);

    const imageToSend = selectedImage;
    setMessage("");
    setSelectedImage(null);
    setIsLoading(true);

    try {
      let analysisReport = "";

      if (imageToSend) {
        // 📸 有圖片時：使用 FileSystem/legacy 避開 FormDataPart 錯誤
        const uploadResult = await FileSystem.uploadAsync(BACKEND_URL, imageToSend, {
          httpMethod: "POST",
          uploadType: FileSystem.FileSystemUploadType.MULTIPART,
          fieldName: "scamImage",
          headers: await offlineAuthHeaders(),
          parameters: {
            text: `${trimmedMessage || "請分析這張聊天截圖。"}\n\n請額外分析對話中的心理操控手法。請只回傳有效 JSON，不要使用 Markdown，格式為：{"quote":"截圖中最具代表性的原句；沒有則填空字串","alert":"一句簡短風險提示","signals":[{"label":"情緒勒索","score":0},{"label":"信任施壓","score":0},{"label":"金錢要求","score":0}],"summary":"簡短說明判斷依據及建議"}。score 為 0 到 100 的風險指標；沒有證據的指標請給低分，不可臆測截圖中不存在的對話。`,
          },
        });

        if (uploadResult.status !== 200) {
          throw new Error(`伺服器回應異常 (${uploadResult.status})`);
        }

        const result = JSON.parse(uploadResult.body);
        if (result.success && result.data?.analysisReport) {
          analysisReport = result.data.analysisReport;
        } else {
          throw new Error(result.message || "圖片分析失敗");
        }
      } else {
        // 💬 純文字時：使用 JSON 發送
        const response = await fetch(BACKEND_URL, {
          method: "POST",
          headers: {
          "Content-Type": "application/json",
          ...(await offlineAuthHeaders())
        },
        redirect: "error",
          body: JSON.stringify({
            text: trimmedMessage,
          }),
        });

        const result = await response.json();
        if (result.success && result.data?.analysisReport) {
          analysisReport = result.data.analysisReport;
        } else {
          throw new Error(result.message || "文字分析失敗");
        }
      }

      if (analysisReport) {
        saveMessages((current) => [
          ...current,
          {
            id: `ai-${Date.now()}`,
            sender: "ai",
            type: "text",
            text: analysisReport,
            psychologyAnalysis: Boolean(imageToSend),
          },
        ]);
      }
    } catch (error: any) {
      console.error("Scam Core API Error:", error);
      Alert.alert("分析失敗", error.message || "無法連線防詐分析伺服器，請確認網路與後端服務狀態。");
    } finally {
      setIsLoading(false);
    }
  };

  const pickChatRecord = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
    if (!result.canceled) {
      setAnalysisFile(result.assets[0].uri);
      setAnalysisStage(2);
    }
  };

  const renderAnalysis = () => (
    <View style={styles.analysisWrap}>
      <Text style={styles.analysisTitle}>{analysisStage === 2 ? "分析中" : analysisStage >= 3 ? "分析結果與事件時間軸" : "分析聊天紀錄"}</Text>
      <Text style={styles.analysisSub}>上傳資料　›　確認內容　›　開始分析</Text>
      {analysisStage < 2 ? <View style={styles.uploadCard}>
        <Ionicons name="cloud-upload-outline" size={48} color="#397bf2" />
        <Text style={styles.uploadTitle}>上傳完整聊天紀錄</Text>
        <Text style={styles.analysisSub}>目前支援聊天截圖</Text>
        {analysisFile ? <Text style={styles.analysisSub}>{analysisFile.split("/").pop()}</Text> : null}
        <TouchableOpacity style={styles.analysisButton} onPress={pickChatRecord}><Text style={styles.analysisButtonText}>選擇截圖</Text></TouchableOpacity>
      </View> : analysisStage === 1 ? <View style={styles.resultCard}>
        {analysisImagePreview ? <Image source={{ uri: analysisImagePreview }} style={styles.analysisPreview} resizeMode="contain" /> : null}
        <Text style={styles.uploadTitle}>確認要分析這張截圖嗎？</Text>
        <Text style={styles.analysisSub}>{analysisFile?.split("/").pop()}</Text>
        <TouchableOpacity style={styles.analysisButton} onPress={() => setAnalysisStage(2)}><Text style={styles.analysisButtonText}>開始分析</Text></TouchableOpacity>
        <TouchableOpacity style={styles.changeFileButton} onPress={pickChatRecord}><Text style={styles.changeFileText}>重新選擇</Text></TouchableOpacity>
      </View> : analysisStage === 2 ? <View style={styles.resultCard}>
        <ActivityIndicator size="large" color="#397bf2" />
        <Text style={styles.uploadTitle}>正在分析對話…</Text><Text style={styles.analysisSub}>整理訊息並辨識可疑事件</Text>
        <TouchableOpacity style={styles.analysisButton} onPress={() => setAnalysisStage(3)}><Text style={styles.analysisButtonText}>查看分析結果</Text></TouchableOpacity>
      </View> : <View style={styles.resultCard}>
        <View style={styles.riskBanner}><Ionicons name="warning" size={24} color="#dc2626"/><Text style={styles.riskTitle}>高風險　92/100</Text></View>
        <Text style={styles.sectionTitle}>分析摘要</Text><Text style={styles.analysisBody}>對話出現保證獲利、要求下載不明平台及催促轉帳等特徵，符合常見投資詐騙手法。</Text>
        <Text style={styles.sectionTitle}>關鍵事件時間軸</Text>
        {["首次接觸投資機會", "要求下載不明平台", "要求轉帳匯款", "阻止求證並要求保密"].map((event, index) => <View key={event} style={styles.eventRow}><View style={styles.eventDot}/><Text style={styles.analysisBody}>第 {42 + index * 34} 則　{event}</Text></View>)}
        <TouchableOpacity style={styles.analysisButton} onPress={() => { setAnalysisStage(0); setAnalysisFile(null); setAnalysisImagePreview(null); }}><Text style={styles.analysisButtonText}>重新分析</Text></TouchableOpacity>
      </View>}
      {analysisStage >= 3 ? <Text style={styles.analysisHint}>此為介面示意結果，尚未連接聊天截圖辨識服務。請勿依此示意分數判斷真偽。</Text> : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Header 頂欄（已還原返回按鈕） */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.replace("/(tabs)")}
            activeOpacity={0.75}
          >
            <Ionicons name="chevron-back" size={36} color="#0d0d0d" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>AI防詐多模態聊天室</Text>

          <TouchableOpacity
            style={styles.clearButton}
            onPress={handleClearHistory}
            activeOpacity={0.75}
            disabled={isLoading}
          >
            <Ionicons name="trash-outline" size={24} color="#64748b" />
          </TouchableOpacity>
        </View>

        {/* 聊天對話紀錄滾動區 */}
        {analysisStage > 0 ? renderAnalysis() : <ScrollView
          style={styles.chatArea}
          contentContainerStyle={styles.chatContent}
          showsVerticalScrollIndicator={false}
          ref={(ref) => ref?.scrollToEnd({ animated: true })}
        >
          {messages.map((item) => (
            <View
              key={item.id}
              style={[
                styles.messageRow,
                item.sender === "user" ? styles.rowUser : styles.rowAI,
              ]}
            >
              {item.type === "text" ? (
                <View style={item.sender === "user" ? styles.userBubble : item.psychologyAnalysis ? styles.psychBubble : styles.aiBubble}>
                  {item.sender === "user" ? (
                    <Text style={styles.userBubbleText}>{item.text}</Text>
                  ) : item.psychologyAnalysis ? (
                    <View style={styles.psychCard}>
                      <View style={styles.psychHeadingRow}>
                        <Text style={styles.psychTitle}>AI 心理操控分析</Text>
                        <Ionicons name="pulse-outline" size={20} color="#e5e7eb" />
                      </View>
                      <Text style={styles.psychBrand}>AI-Shield · 對話分析</Text>
                      {(() => {
                        const report = parsePsychologyReport(item.text);
                        return <>
                          {report.quote ? <Text style={styles.psychQuote}>「{report.quote}」</Text> : null}
                          {report.alert ? <View style={styles.psychAlert}><Ionicons name="warning-outline" size={15} color="#fb7185" /><Text style={styles.psychAlertText}>{report.alert}</Text></View> : null}
                          {report.signals?.length ? report.signals.map((signal, index) => (
                            <View key={`${signal.label}-${index}`} style={styles.signalRow}>
                              <View style={styles.signalLabelRow}><Text style={styles.signalLabel}>{signal.label}</Text><Text style={styles.signalScore}>{signal.score}%</Text></View>
                              <View style={styles.signalTrack}><View style={[styles.signalFill, { width: `${signal.score}%` }]} /></View>
                            </View>
                          )) : null}
                          {report.summary ? <Text style={styles.psychSummary}>{report.summary}</Text> : null}
                          <Text style={styles.psychFootnote}>以上指標為 AI 對話線索分析，不能直接視為詐騙機率。</Text>
                        </>;
                      })()}
                    </View>
                  ) : (
                    <Markdown style={{
                        body: { color: "#111827", fontSize: 16 },
                        strong: { fontWeight: 'bold' }
                    }}>
                      {item.text}
                    </Markdown>
                  )}
                </View>
              ) : item.type === "image" ? (
                <View style={styles.imageBubble}>
                  <Image source={{ uri: item.uri }} style={styles.chatImage} />
                </View>
              ) : (
                <View style={styles.audioBubble}>
                  <View style={styles.audioIconCircle}>
                    <Ionicons name="mic" size={18} color="#ffffff" />
                  </View>
                  <View style={styles.audioMeta}>
                    <Text style={styles.audioTitle}>{item.audioName || "通話錄音檔"}</Text>
                    <Text style={styles.audioTranscript} numberOfLines={2}>
                      {item.text}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          ))}

          {/* AI 正在思考分析的等待提示 */}
          {isLoading && (
            <View style={styles.rowAI}>
              <View style={[styles.aiBubble, styles.loadingBubble]}>
                <ActivityIndicator size="small" color="#397bf2" style={{ marginRight: 8 }} />
                <Text style={styles.aiBubbleText}>AI 防詐專家正在多模態辨識中...</Text>
              </View>
            </View>
          )}
        </ScrollView>}

        {/* 挑選圖片後的預覽小框 */}
        {selectedImage && (
          <View style={styles.previewContainer}>
            <Image source={{ uri: selectedImage }} style={styles.previewImage} />
            <TouchableOpacity style={styles.closePreview} onPress={() => setSelectedImage(null)}>
              <Ionicons name="close-circle" size={22} color="#ff4d4f" />
            </TouchableOpacity>
          </View>
        )}

        {/* 下方輸入控制工具列 */}
        <View style={styles.inputBar}>
          <TouchableOpacity
            style={styles.toolButton}
            onPress={handleAttachImage}
            activeOpacity={0.75}
            disabled={isLoading}
          >
            <Ionicons name="image-outline" size={26} color="#0d0d0d" />
          </TouchableOpacity>

          <View style={styles.inputBox}>
            <TextInput
              style={styles.input}
              placeholder={selectedImage ? "已附加圖片，可在此補充對話細節..." : "輸入文字、上傳圖片或語音..."}
              placeholderTextColor="#9aa4b2"
              value={message}
              onChangeText={setMessage}
              multiline
              editable={!isLoading}
            />
          </View>

          {/* 🎙️ 即時語音轉文字按鈕 */}
          <TouchableOpacity
            style={[styles.toolButton, isRecording && styles.toolButtonRecording]}
            onPress={() => {
              if (recognitionActiveRef.current) {
                void stopVoiceRecognition();
              } else {
                void startVoiceRecognition();
              }
            }}
            activeOpacity={0.6}
            disabled={isLoading}
          >
            <Ionicons
              name={isRecording ? "mic" : "mic-outline"}
              size={26}
              color={isRecording ? "#ef4444" : "#397bf2"}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolButton}
            onPress={handleSend}
            activeOpacity={0.75}
            disabled={isLoading}
          >
            <Ionicons
              name="paper-plane-outline"
              size={26}
              color={message.trim() || selectedImage ? "#397bf2" : "#94a3b8"}
            />
          </TouchableOpacity>
        </View>

        {/* 🎙️ 語音即時轉文字時的懸浮提示 HUD */}
        {isRecording && (
          <View style={styles.recordingOverlay}>
            <View style={styles.recordingPulse}>
              <Ionicons name="mic" size={32} color="#ffffff" />
            </View>
            <Text style={styles.recordingText}>
              正在即時語音轉文字... 00:{recordingSeconds < 10 ? `0${recordingSeconds}` : recordingSeconds}
            </Text>
            {liveTranscript ? (
              <View style={styles.liveTranscriptBox}>
                <Text style={styles.liveTranscriptText} numberOfLines={3}>
                  {liveTranscript}
                </Text>
              </View>
            ) : (
              <Text style={styles.recordingHint}>請開始說話，將即時辨識為中文文字...</Text>
            )}
            <TouchableOpacity
              style={styles.stopRecordingButton}
              onPress={stopVoiceRecognition}
              activeOpacity={0.8}
            >
              <Text style={styles.stopRecordingText}>完成並送交 AI 分析</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 🎙️ 語音轉文字輔助與範例彈窗 */}
        {showFallbackModal && (
          <Modal visible={showFallbackModal} transparent animationType="fade">
            <TouchableOpacity
              style={styles.fallbackOverlay}
              activeOpacity={1}
              onPress={() => setShowFallbackModal(false)}
            >
              <View style={styles.fallbackCard}>
                <View style={styles.fallbackHeader}>
                  <Text style={styles.fallbackTitle}>🎙️ 語音即時轉文字</Text>
                  <TouchableOpacity onPress={() => setShowFallbackModal(false)}>
                    <Ionicons name="close" size={22} color="#64748b" />
                  </TouchableOpacity>
                </View>
                <Text style={styles.fallbackSubtitle}>
                  可直接點擊下方輸入框並利用手機鍵盤上的「麥克風按鍵」進行即時語音聽寫：
                </Text>

                <TextInput
                  style={styles.fallbackInput}
                  placeholder="點此使用手機鍵盤語音輸入..."
                  placeholderTextColor="#94a3b8"
                  value={message}
                  onChangeText={setMessage}
                  multiline
                />

                <TouchableOpacity
                  style={styles.fallbackSendButton}
                  onPress={() => {
                    setShowFallbackModal(false);
                    if (message.trim()) {
                      sendTranscribedText(message.trim());
                    }
                  }}
                >
                  <Text style={styles.fallbackSendText}>送交 AI 分析</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </Modal>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  psychCard: { width: "100%", backgroundColor: "#050505", borderRadius: 14, padding: 14, borderWidth: 1, borderColor: "#1f1f1f" },
  psychBubble: { width: "94%", maxWidth: "94%", padding: 0, backgroundColor: "transparent", borderWidth: 0 },
  psychHeadingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  psychTitle: { color: "#f8fafc", fontSize: 16, fontWeight: "800" },
  psychBrand: { color: "#a1a1aa", fontSize: 11, marginTop: 3, marginBottom: 16 },
  psychQuote: { color: "#f4f4f5", fontSize: 14, lineHeight: 21, marginBottom: 16 },
  psychAlert: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 13 },
  psychAlertText: { color: "#d4d4d8", fontSize: 12, fontWeight: "700", flex: 1 },
  signalRow: { marginBottom: 10 },
  signalLabelRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 5 },
  signalLabel: { color: "#d4d4d8", fontSize: 12 },
  signalScore: { color: "#f4f4f5", fontSize: 12, fontWeight: "600" },
  signalTrack: { height: 7, backgroundColor: "#27272a", borderRadius: 5, overflow: "hidden" },
  signalFill: { height: "100%", backgroundColor: "#ef4444", borderRadius: 5 },
  psychSummary: { color: "#d4d4d8", fontSize: 12, lineHeight: 18, marginTop: 4 },
  psychFootnote: { color: "#a1a1aa", fontSize: 10, lineHeight: 15, marginTop: 12 },
  analysisWrap: { flex: 1, backgroundColor: "#f8fbff", padding: 18 },
  analysisTitle: { color: "#111827", fontSize: 20, fontWeight: "800", textAlign: "center", marginBottom: 8 },
  analysisSub: { color: "#64748b", fontSize: 12, textAlign: "center", marginBottom: 18 },stepsRow: { flexDirection: "row", justifyContent: "space-around", marginBottom: 24 },stepItem: { alignItems: "center", gap: 5 }, stepDot: { width: 28, height: 28, borderRadius: 14, backgroundColor: "#cbd5e1", alignItems: "center", justifyContent: "center" },stepActive: { backgroundColor: "#397bf2" }, stepNum: { color: "white", fontWeight: "700" }, stepLabel: { color: "#64748b", fontSize: 11 },analysisPreview: { width: "100%", height: 220, marginBottom: 12, backgroundColor: "#f1f5f9", borderRadius: 12 }, changeFileButton: { alignItems: "center", padding: 12 }, changeFileText: { color: "#397bf2", fontWeight: "700" },
  uploadCard: { flex: 1, maxHeight: 330, borderRadius: 18, borderWidth: 1, borderStyle: "dashed", borderColor: "#cbd5e1", backgroundColor: "white", alignItems: "center", justifyContent: "center", padding: 22, gap: 12 },
  uploadTitle: { color: "#111827", fontSize: 17, fontWeight: "800", textAlign: "center" },
  analysisButton: { backgroundColor: "#397bf2", paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12, marginTop: 14, alignItems: "center" },
  analysisButtonText: { color: "white", fontWeight: "700" },
  resultCard: { backgroundColor: "white", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#e5e7eb", alignItems: "stretch" },
  riskBanner: { backgroundColor: "#fee2e2", borderRadius: 12, padding: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  riskTitle: { color: "#b91c1c", fontWeight: "800", fontSize: 16 },
  sectionTitle: { color: "#111827", fontWeight: "800", fontSize: 15, marginTop: 12, marginBottom: 5 },
  analysisBody: { color: "#334155", fontSize: 13, lineHeight: 20 },
  eventRow: { borderLeftWidth: 2, borderLeftColor: "#f87171", paddingLeft: 12, paddingVertical: 8 },
  eventDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#ef4444", position: "absolute", left: -5, top: 14 },
  analysisHint: { color: "#64748b", fontSize: 11, lineHeight: 16, marginTop: 12 },
  safeArea: { flex: 1, backgroundColor: "#ffffff" },
  screen: { flex: 1, backgroundColor: "#ffffff" },
  header: {
    height: 74,
    backgroundColor: "#ffffff",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 9,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  backButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  headerTitle: { color: "#111827", fontSize: 18, fontWeight: "700" },
  clearButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  chatArea: { flex: 1, backgroundColor: "#f8fbff" },
  chatContent: { paddingHorizontal: 14, paddingTop: 16, paddingBottom: 18 },
  
  // 訊息列基本與動態左右靠齊樣式
  messageRow: { flexDirection: "row", marginBottom: 12 },
  rowUser: { justifyContent: "flex-end" },
  rowAI: { justifyContent: "flex-start" },

  // 使用者對話泡泡
  userBubble: {
    maxWidth: "78%",
    borderRadius: 16,
    borderBottomRightRadius: 4,
    backgroundColor: "#397bf2",
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  userBubbleText: { color: "#ffffff", fontSize: 14, lineHeight: 20 },

  // AI 專家對話泡泡
  aiBubble: {
    maxWidth: "78%",
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    backgroundColor: "#ffffff",
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  aiBubbleText: { color: "#1f2937", fontSize: 14, lineHeight: 22 },
  loadingBubble: { flexDirection: "row", alignItems: "center", backgroundColor: "#f3f4f6" },

  // 圖片對話泡泡容器與樣式
  imageBubble: {
    width: 190,
    height: 190,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    backgroundColor: "#e9eef6",
    overflow: "hidden",
  },
  chatImage: { width: "100%", height: "100%" },
  
  // 圖片挑選暫存預覽區樣式
  previewContainer: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: "#f1f4f8",
    alignItems: "center",
  },
  previewImage: { width: 55, height: 55, borderRadius: 6 },
  closePreview: { position: "absolute", top: 2, left: 58 },

  // 下方輸入列樣式
  inputBar: {
    minHeight: 56,
    backgroundColor: "#ffffff",
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 6,
    paddingTop: 7,
    paddingBottom: 7,
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  toolButton: { width: 30, height: 40, alignItems: "center", justifyContent: "center" },
  inputBox: {
    flex: 1,
    minHeight: 38,
    maxHeight: 92,
    borderRadius: 8,
    backgroundColor: "#f1f4f8",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  input: {
    color: "#111827",
    fontSize: 14,
    lineHeight: 18,
    paddingVertical: Platform.OS === "ios" ? 9 : 6,
    textAlignVertical: "center",
  },

  // 🎵 語音錄音泡泡
  audioBubble: {
    maxWidth: "82%",
    borderRadius: 16,
    borderBottomRightRadius: 4,
    backgroundColor: "#2563eb",
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  audioIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  audioMeta: { flex: 1 },
  audioTitle: { color: "#ffffff", fontSize: 13, fontWeight: "700", marginBottom: 2 },
  audioTranscript: { color: "rgba(255, 255, 255, 0.85)", fontSize: 11, lineHeight: 15 },

  // 🎙️ 按住錄音浮動 HUD 樣式
  toolButtonRecording: {
    backgroundColor: "#fee2e2",
    borderRadius: 8,
  },
  recordingOverlay: {
    position: "absolute",
    top: "38%",
    left: "15%",
    right: "15%",
    backgroundColor: "rgba(17, 24, 39, 0.92)",
    borderRadius: 20,
    paddingVertical: 24,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 12,
  },
  recordingPulse: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  recordingText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "800",
    marginBottom: 6,
  },
  recordingHint: {
    color: "#cbd5e1",
    fontSize: 12,
  },
  liveTranscriptBox: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginVertical: 10,
    width: "100%",
  },
  liveTranscriptText: {
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    fontWeight: "600",
  },
  stopRecordingButton: {
    marginTop: 10,
    backgroundColor: "#397bf2",
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  stopRecordingText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },

  // 🎙️️ 語音轉文字彈窗樣式
  fallbackOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  fallbackCard: {
    width: "100%",
    borderRadius: 20,
    backgroundColor: "#ffffff",
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  fallbackHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  fallbackTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#0f172a",
  },
  fallbackSubtitle: {
    fontSize: 12,
    color: "#64748b",
    lineHeight: 18,
    marginBottom: 14,
  },
  fallbackInput: {
    minHeight: 64,
    maxHeight: 100,
    borderRadius: 12,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 10,
    fontSize: 14,
    color: "#0f172a",
    marginBottom: 12,
  },
  fallbackSendButton: {
    marginTop: 6,
    backgroundColor: "#397bf2",
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  fallbackSendText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
});
