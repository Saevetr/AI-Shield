import UserNotifications
import ReplayKit
import Vision
import CoreMedia
import ImageIO
import Foundation
import Security

class SampleHandler: RPBroadcastSampleHandler {

    private var lastAnalysisTime: TimeInterval = 0
    private var lastNotificationTime: TimeInterval = 0

    // 記錄上一個畫面的文字
    private var previousLines = Set<String>()

    // 記錄已經分析過的文字
    private var analyzedLines = Set<String>()

    private var hasBaseline = false
    private var warmupUntil: TimeInterval = 0
    private let groupID = "group.com.aishield.CallerIDTest"
    private let cloudLock = NSLock()
    private var cloudTask: URLSessionDataTask?
    private var cloudGeneration = UUID()

    private func cancelCloud() {
        cloudLock.lock()
        cloudGeneration = UUID()
        cloudTask?.cancel()
        cloudTask = nil
        cloudLock.unlock()
    }


    private func readSharedToken() -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String:
                "com.aishield.CallerIDTest.screen-test",
            kSecAttrAccount as String:
                "screen-token",
            kSecAttrAccessGroup as String:
                "2XLHULN5U4.com.aishield.CallerIDTest.shared",
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]

        var item: CFTypeRef?
        guard SecItemCopyMatching(
            query as CFDictionary, &item
        ) == errSecSuccess,
        let data = item as? Data,
        let token = String(data: data, encoding: .utf8),
        token.range(
            of: "^[a-fA-F0-9]{64}$",
            options: .regularExpression
        ) != nil else {
            return nil
        }

        return token
    }

    private func analyzeCloud(text: String, matched: [String]) {
        guard let token = readSharedToken() else {
            print("尚未設定螢幕偵測測試憑證")
            if !matched.isEmpty {
                sendWarning(matched: matched)
            }
            return
        }

        guard let url = URL(string: "https://antelope-revolving-deletion.ngrok-free.dev/api/check/analyze-screen") else { sendWarning(matched: matched); return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 45
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["text": text])
        request.setValue("true", forHTTPHeaderField: "ngrok-skip-browser-warning")
        cloudLock.lock()
        let generation = cloudGeneration
        guard cloudTask == nil else { cloudLock.unlock(); if !matched.isEmpty { sendWarning(matched: matched) }; return }
        let task = URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            guard let self = self else { return }
            self.cloudLock.lock()
            defer { self.cloudLock.unlock() }
            guard generation == self.cloudGeneration else { return }
            self.cloudTask = nil
            guard UserDefaults(suiteName: self.groupID)?.bool(forKey: "cloudAnalysisEnabledV2") == true else { return }
            guard (response as? HTTPURLResponse)?.statusCode == 200,
                  let data = data,
                  let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  json["success"] as? Bool == true,
                  let result = json["data"] as? [String: Any],
                  let status = result["analysisStatus"] as? [String: Bool],
                  status["ai"] == true,
                  let psychology = result["psychology"] as? [String: Any],
                  let score = psychology["overallScore"] as? Int else {
                print("雲端分析失敗 HTTP \((response as? HTTPURLResponse)?.statusCode ?? 0)"); if !matched.isEmpty { self.sendWarning(matched: matched) }; return
            }
            let level = psychology["riskLevel"] as? String ?? "unknown"
            let label = ["high":"高風險", "medium":"中風險", "low":"低風險"][level] ?? "資訊不足"
            guard result["shouldWarn"] as? Bool == true else { return }
            let summary = "\(label)｜整體加權分數 \(score)/100｜Azure \(status["database"] == true ? "分析完成" : "未完成")"
            self.sendWarning(matched: result["keywords"] as? [String] ?? matched, reason: result["reason"] as? String, summary: summary, advice: result["advice"] as? [String] ?? [], psychology: psychology)
        }
        cloudTask = task
        task.resume()
        cloudLock.unlock()
    }

    private let keywords = [
        "保證獲利",
        "匯款",
        "投資平台",
        "穩賺不賠",
        "解除分期",
        "驗證碼"
    ]

    override func broadcastStarted(
        withSetupInfo setupInfo: [String : NSObject]?
    ) {
        previousLines.removeAll()
        analyzedLines.removeAll()
        hasBaseline = false
        lastAnalysisTime = 0
        lastNotificationTime = 0
        warmupUntil = Date().timeIntervalSince1970 + 10

        print("🟢 螢幕防護已啟動")
        let groupID = "group.com.aishield.CallerIDTest"

        let groupAvailable = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: groupID
        ) != nil

        let cloudEnabled = UserDefaults(
            suiteName: groupID
        )?.bool(forKey: "cloudAnalysisEnabledV2") ?? false

        print("螢幕辨識 App Group：\(groupAvailable)")
        print("螢幕辨識雲端授權：\(cloudEnabled)")

    }
    

    override func broadcastPaused() {
        cancelCloud()
        print("🟡 螢幕防護已暫停")
    }

    override func broadcastResumed() {
        warmupUntil = Date().timeIntervalSince1970 + 10
        hasBaseline = false
        print("🟢 螢幕防護已恢復")
    }

    override func broadcastFinished() {
        previousLines.removeAll()
        analyzedLines.removeAll()
        hasBaseline = false

        cancelCloud()
        print("🔴 螢幕防護已停止")
    }

    override func processSampleBuffer(
        _ sampleBuffer: CMSampleBuffer,
        with sampleBufferType: RPSampleBufferType
    ) {

        guard sampleBufferType == .video else {
            return
        }

        let now = Date().timeIntervalSince1970

        // 每隔 3 秒辨識一次
        guard now - lastAnalysisTime >= 3 else {
            return
        }

        lastAnalysisTime = now

        guard let pixelBuffer =
            CMSampleBufferGetImageBuffer(sampleBuffer)
        else {
            return
        }

        let request = VNRecognizeTextRequest()

        request.recognitionLevel = .accurate

        request.recognitionLanguages = [
            "zh-Hant",
            "en-US"
        ]

        request.usesLanguageCorrection = true

        let handler = VNImageRequestHandler(
            cvPixelBuffer: pixelBuffer,
            orientation: .up,
            options: [:]
        )

        do {
            try handler.perform([request])

            let observations = request.results ?? []
            let fullText = observations.compactMap { $0.topCandidates(1).first?.string }.map { normalize($0) }.joined()
            let ownScreenMarkers = ["麥騙AI即時防護", "啟用雲端AI分析", "麥騙AIShield｜即時防護", "展示模式：由Mac測試代理授權", "開啟防詐通知", "已下載電話數量", "疑似詐騙警告", "AIShield防詐警告", "查看完整警告", "安全防護建議", "螢幕廣播", "停止廣播", "ScreenBroadcast"]
            if ownScreenMarkers.contains(where: { fullText.contains($0) }) {
                hasBaseline = false
                return
            }

            // 排除畫面最上方與最下方的部分介面
            let lines = observations.compactMap {
                observation -> String? in

                let box = observation.boundingBox

                guard box.midY > 0.12,
                      box.midY < 0.85 else {
                    return nil
                }

                guard let text = observation
                    .topCandidates(1).first?.string
                else {
                    return nil
                }

                return normalize(text)
            }
            .filter { !$0.isEmpty }

            guard !lines.isEmpty else {
                return
            }

            let currentLines = Set(lines)

            // 避免辨識自己的防詐警告畫面
            let screenText = lines.joined(separator: " ")

            if screenText.contains("AIShield防詐警告")
                || screenText.contains("疑似詐騙警告")
                || screenText.contains("安全防護建議")
                || screenText.contains("查看完整警告") {

                return
            }

            // 第一次辨識：建立畫面基準
            // 不針對原本存在的舊文字發送通知
            if now < warmupUntil || !hasBaseline {

                previousLines = currentLines
                analyzedLines.formUnion(currentLines)

                hasBaseline = now >= warmupUntil

                print("📋 已建立初始畫面基準")

                return
            }

            // 找出新出現且尚未分析過的文字
            let newLines = currentLines
                .subtracting(previousLines)
                .subtracting(analyzedLines)

            previousLines = currentLines

            guard !newLines.isEmpty else {
                return
            }

            // 只比對新出現的文字
            let matched = keywords.filter { keyword in

                newLines.contains { line in
                    line.contains(keyword)
                }
            }

            // 僅傳送新增 OCR 行；展示期間須取得相關人員同意。
            if UserDefaults(suiteName: groupID)?.bool(forKey: "cloudAnalysisEnabledV2") == true,
               now - lastNotificationTime >= 15 {
                let text = String(lines.filter { newLines.contains($0) }.joined(separator: "\n").prefix(1500))
                if text.count >= 2 {
                    analyzedLines.formUnion(newLines)
                    lastNotificationTime = now
                    analyzeCloud(text: text, matched: matched)
                    return
                }
            }

            if matched.isEmpty {

                analyzedLines.formUnion(newLines)

                print("✅ 新增文字未命中風險關鍵字")

                return
            }

            // 冷卻期間暫不發送通知
            // 保留可疑文字供下一次重新檢查
            guard now - lastNotificationTime >= 30 else {

                let riskyLines = newLines.filter { line in
                    keywords.contains { line.contains($0) }
                }

                previousLines.subtract(riskyLines)

                return
            }

            analyzedLines.formUnion(newLines)

            lastNotificationTime = now

            sendWarning(matched: matched)

        } catch {
            print("❌ OCR 辨識失敗：\(error)")
        }
    }

    // 統一文字格式，減少空白造成的重複辨識
    private func normalize(_ text: String) -> String {

        return text
            .precomposedStringWithCanonicalMapping
            .components(separatedBy: .whitespacesAndNewlines)
            .joined()
    }

    // 發送防詐通知
    
    private func generateWarningReason(
        matched: [String]
    ) -> String {

        var reasons: [String] = []

        if matched.contains("保證獲利")
            || matched.contains("穩賺不賠")
            || matched.contains("投資平台") {

            reasons.append(
                "疑似利用高報酬或保證獲利話術誘導投資，請留意假投資詐騙風險。"
            )
        }

        if matched.contains("解除分期") {

            reasons.append(
                "疑似假冒客服，以解除分期付款為由要求操作帳戶或 ATM，請勿依照陌生人指示操作。"
            )
        }

        if matched.contains("驗證碼") {

            reasons.append(
                "請留意對方是否試圖取得您的驗證碼，以避免帳號遭到盜用或發生未授權交易。"
            )
        }

        if matched.contains("匯款") {

            reasons.append(
                "訊息涉及金錢交易，請先確認對方身分及交易真實性，切勿輕易匯款。"
            )
        }

        if reasons.isEmpty {

            return "訊息包含疑似詐騙特徵，請提高警覺並確認資訊真實性。"
        }

        return reasons.joined(separator: "\n\n")
    }

    private func sendWarning(matched: [String], reason: String? = nil, summary: String = "本機防護｜未取得 AI 分數", advice: [String] = [], psychology: [String: Any] = [:]) {

        let content = UNMutableNotificationContent()

        content.title = "⚠️ AI Shield 防詐警告"

        content.body = "偵測到疑似詐騙訊息，請提高警覺，避免財產損失。"

        content.sound = .default

        content.interruptionLevel = .timeSensitive

        content.categoryIdentifier = "SCAM_WARNING"

        content.userInfo = [
            "type": "scam_warning",
            "keywords": matched,
            "keywordCount": matched.count,
            "reason": reason ?? generateWarningReason(matched: matched),
            "summary": summary,
            "advice": advice,
            "psychology": psychology
        ]

        let request = UNNotificationRequest(
            identifier: UUID().uuidString,
            content: content,
            trigger: nil
        )

        UNUserNotificationCenter.current()
            .add(request) { error in

            if let error = error {
                print("通知發送失敗：\(error)")
            } else {
                print("⚠️ 新增文字防詐通知已提交")
            }
        }
    }
}
