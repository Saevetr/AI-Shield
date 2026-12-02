
import UserNotifications
import ReplayKit
import Vision
import CoreMedia
import ImageIO
import Foundation

class SampleHandler: RPBroadcastSampleHandler {

    private var lastAnalysisTime: TimeInterval = 0
    private var lastNotificationTime: TimeInterval = 0

    // 記錄上一個畫面的文字
    private var previousLines = Set<String>()

    // 記錄已經分析過的文字
    private var analyzedLines = Set<String>()

    private var hasBaseline = false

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

        print("🟢 螢幕防護已啟動")
    }

    override func broadcastPaused() {
        print("🟡 螢幕防護已暫停")
    }

    override func broadcastResumed() {
        hasBaseline = false
        print("🟢 螢幕防護已恢復")
    }

    override func broadcastFinished() {
        previousLines.removeAll()
        analyzedLines.removeAll()
        hasBaseline = false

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
            if !hasBaseline {

                previousLines = currentLines
                analyzedLines.formUnion(currentLines)

                hasBaseline = true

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

    private func sendWarning(matched: [String]) {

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
            "reason": generateWarningReason(matched: matched)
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
