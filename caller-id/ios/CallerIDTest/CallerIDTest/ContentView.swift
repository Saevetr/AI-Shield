import UserNotifications
import CallKit
import SwiftUI
import Foundation
import Security

struct CallerEntry: Codable {
    let phoneNumber: Int64
    let label: String
}

struct CallerListResponse: Codable {
    let success: Bool
    let total: Int
    let updatedAt: String
    let data: [CallerEntry]
}

struct ContentView: View {

    private let groupID =
        "group.com.aishield.CallerIDTest"

    @State private var status = "尚未同步"
    @State private var total = 0
    @State private var isLoading = false

    @State private var cloudEnabled = false
    @State private var showConsent = false
    @State private var groupAvailable = false
    @State private var testToken = ""
    @State private var tokenConfigured = false
    @State private var aiTestResult = ""
    @State private var aiTesting = false

    var body: some View {

        ScrollView {

            VStack(spacing: 25) {

                Image(systemName: "shield.checkered")
                    .font(.system(size: 65))
                    .foregroundStyle(.blue)

                Text("AI Shield")
                    .font(.largeTitle)
                    .bold()

                Text("麥騙 AI 即時防護")
                    .font(.title2)

                Button("開啟防詐通知") {

                    UNUserNotificationCenter.current()
                        .requestAuthorization(
                            options: [.alert, .sound, .badge]
                        ) { granted, error in

                            print("通知授權結果：\(granted)")
                        }
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)

                // MARK: 雲端 AI 防護

                VStack(alignment: .leading, spacing: 15) {

                    Label(
                        "AI 即時防詐",
                        systemImage: "shield.lefthalf.filled"
                    )
                    .font(.headline)
                    .foregroundStyle(.blue)

                    Toggle(
                        "啟用雲端 AI 分析",
                        isOn: Binding(
                            get: {
                                cloudEnabled
                            },
                            set: { enabled in

                                if enabled {
                                    showConsent = true
                                } else {
                                    saveCloudSetting(false)
                                }
                            }
                        )
                    )
                    .tint(.green)
                    .disabled(!groupAvailable)

                    HStack {

                        Circle()
                            .fill(
                                cloudEnabled
                                ? Color.green
                                : Color.gray
                            )
                            .frame(width: 10, height: 10)

                        Text(
                            cloudEnabled
                            ? "已授權雲端 AI 分析"
                            : "本機關鍵字防護模式"
                        )
                        .font(.subheadline)
                    }

                    Text(
                        "授權後，可透過 Azure 與 Gemini AI 分析新增的畫面文字。"
                    )
                    .font(.caption)
                    .foregroundStyle(.secondary)

                    Text(
                        "開發展示模式：新增畫面文字可能上傳，請僅使用已同意的虛構測試內容。"
                    )
                    .font(.caption)
                    .foregroundStyle(.orange)

                    Text(
                        "請勿在螢幕防護期間開啟密碼、銀行帳戶或其他敏感資料畫面。"
                    )
                    .font(.caption)
                    .foregroundStyle(.secondary)

                    if !groupAvailable {

                        Text("App Group 共用容器無法使用")
                            .font(.caption)
                            .foregroundStyle(.red)
                    }
                }
                .padding(18)
                .background(
                    Color.blue.opacity(0.07)
                )
                .cornerRadius(16)

                Text("展示模式：由 Mac 測試代理授權，手機不需輸入憑證")
                    .font(.caption)
                    .foregroundStyle(Color.secondary)
                Divider()

                // MARK: 原本的來電辨識功能

                VStack(spacing: 15) {

                    Label(
                        "來電辨識系統",
                        systemImage: "phone.badge.checkmark"
                    )
                    .font(.title2)

                    Text("已下載電話數量")
                        .foregroundStyle(.secondary)

                    Text("\(total) 筆")
                        .font(.system(size: 42))
                        .bold()
                        .foregroundStyle(.blue)

                    Text(status)
                        .multilineTextAlignment(.center)

                    Button {

                        Task {
                            await syncCallerList()
                        }

                    } label: {

                        Text(
                            isLoading
                            ? "同步中..."
                            : "同步電話資料庫"
                        )
                        .frame(maxWidth: .infinity)
                        .padding()
                        .background(Color.blue)
                        .foregroundStyle(.white)
                        .cornerRadius(12)
                    }
                    .disabled(isLoading)
                }
            }
            .padding(30)
        }
        .onAppear {

            groupAvailable =
                FileManager.default.containerURL(
                    forSecurityApplicationGroupIdentifier:
                        groupID
                ) != nil

            cloudEnabled = groupAvailable &&
                (UserDefaults(suiteName: groupID)?
                    .bool(forKey: "cloudAnalysisEnabledV2")
                    ?? false)



            print("App Group 可用：\(groupAvailable)")
            print("雲端分析授權：\(cloudEnabled)")
        }
        .alert(
            "雲端 AI 分析授權",
            isPresented: $showConsent
        ) {

            Button("取消", role: .cancel) {
                saveCloudSetting(false)
            }

            Button("同意啟用") {
                saveCloudSetting(true)
            }

        } message: {

            Text(
                """
                啟用後，未來螢幕防護期間辨識出的新增文字，可能經由 AI Shield 後端傳送至 Gemini AI 進行詐騙分析。

                螢幕辨識不限於 LINE。請僅使用已取得相關人員同意的測試內容，避免顯示私人及敏感資料。

                您可以隨時關閉此功能。展示模式會傳送新增的 OCR 文字（包含一般文字），請勿顯示私人聊天或敏感資訊。
                """
            )
        }
    }

    
    // 測試憑證只存於主程式 Keychain，不存入 UserDefaults。
    private var tokenQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String:
                "com.aishield.CallerIDTest.screen-test",
            kSecAttrAccount as String:
                "screen-token",
            kSecAttrAccessGroup as String:
                "2XLHULN5U4.com.aishield.CallerIDTest.shared"
        ]
    }
    private func readTestToken() -> String? {

        var query = tokenQuery

        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var item: CFTypeRef?

        let status = SecItemCopyMatching(
            query as CFDictionary,
            &item
        )

        if status == errSecSuccess,
           let data = item as? Data {

            return String(data: data, encoding: .utf8)
        }

        // 遷移舊版主程式憑證，不將憑證寫入原始碼。
        var legacy = query
        legacy.removeValue(forKey: kSecAttrAccessGroup as String)
        var oldItem: CFTypeRef?
        guard SecItemCopyMatching(legacy as CFDictionary, &oldItem) == errSecSuccess,
              let oldData = oldItem as? Data,
              let token = String(data: oldData, encoding: .utf8) else { return nil }
        var insert = tokenQuery
        insert[kSecValueData as String] = oldData
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let result = SecItemAdd(insert as CFDictionary, nil)
        return result == errSecSuccess || result == errSecDuplicateItem ? token : nil
    }

    private func saveTestToken() {
        let token = testToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard token.range(of: "^[a-fA-F0-9]{64}$", options: .regularExpression) != nil else {
            aiTestResult = "憑證格式錯誤"
            return
        }
        let attributes: [String: Any] = [kSecValueData as String: Data(token.utf8)]
        var result = SecItemUpdate(tokenQuery as CFDictionary, attributes as CFDictionary)
        if result == errSecItemNotFound {
            var query = tokenQuery
            query[kSecValueData as String] = Data(token.utf8)
            query[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            result = SecItemAdd(query as CFDictionary, nil)
        }
        guard result == errSecSuccess else {
            aiTestResult = "憑證儲存失敗：\(result)"
            return
        }
        testToken = ""
        tokenConfigured = true
        aiTestResult = "憑證已安全儲存，可測試 AI 連線"
    }

    @MainActor
    private func testCloudAnalysis() async {

        guard cloudEnabled else {
            aiTestResult = "尚未授權雲端分析"
            return
        }

        guard let savedToken = readTestToken() else {
            tokenConfigured = false
            aiTestResult = "請先設定測試憑證"
            return
        }

        aiTesting = true
        aiTestResult = "正在進行 Azure 與 Gemini AI 分析..."

        defer {
            aiTesting = false
            testToken = ""
        }

        guard let url = URL(
            string: "https://antelope-revolving-deletion.ngrok-free.dev/api/check/analyze-screen"
        ) else {
            aiTestResult = "API 網址錯誤"
            return
        }

        var request = URLRequest(url: url)

        request.httpMethod = "POST"
        request.timeoutInterval = 45

        request.setValue(
            "application/json",
            forHTTPHeaderField: "Content-Type"
        )

        request.setValue(
            "Bearer \(savedToken)",
            forHTTPHeaderField: "Authorization"
        )

        request.setValue(
            "true",
            forHTTPHeaderField: "ngrok-skip-browser-warning"
        )

        do {

            // 先使用虛構訊息測試，不傳送真實聊天內容

            request.httpBody = try JSONSerialization.data(
                withJSONObject: [
                    "text": "我是銀行客服，你的帳戶出現異常，請立即將存款轉到安全帳戶，不要告訴其他人。"
                ]
            )

            let (data, response) =
                try await URLSession(configuration: .ephemeral).data(for: request)

            guard cloudEnabled else {
                aiTestResult = "雲端分析已關閉"
                return
            }

            guard let http = response as? HTTPURLResponse else {
                aiTestResult = "無法取得伺服器回應"
                return
            }

            guard http.statusCode == 200 else {
                aiTestResult = "API 錯誤：HTTP \(http.statusCode)"
                return
            }

            guard let json =
                try JSONSerialization.jsonObject(with: data)
                    as? [String: Any],

                json["success"] as? Bool == true,

                let result = json["data"] as? [String: Any]

            else {
                aiTestResult = "分析結果格式錯誤"
                return
            }

            let level =
                result["riskLevel"] as? String ?? "unknown"

            let reason =
                result["reason"] as? String ?? "無分析結果"

            let score =
                result["aiScore"] as? Int

            let scoreText =
                score.map { "\($0)/100" } ?? "無法評分"

            let status =
                result["analysisStatus"] as? [String: Bool] ?? [:]

            let databaseOK = status["database"] == true
            let aiOK = status["ai"] == true

            aiTestResult = """
            API 連線成功

            風險等級：\(level)
            AI 語意指標：\(scoreText)

            資料庫分析：\(databaseOK ? "成功" : "失敗")
            Gemini AI：\(aiOK ? "成功" : "失敗")

            警告原因：
            \(reason)
            """

        } catch {

            aiTestResult = "連線失敗：\(error.localizedDescription)"
        }
    }

    
    // MARK: 儲存雲端分析設定

    private func saveCloudSetting(_ enabled: Bool) {

        guard groupAvailable,
              let defaults = UserDefaults(
                suiteName: groupID
              )
        else {
            cloudEnabled = false
            return
        }

        defaults.set(
            enabled,
            forKey: "cloudAnalysisEnabledV2"
        )

        cloudEnabled = enabled

        print("雲端分析授權：\(enabled)")
    }

    // MARK: 原本的電話資料庫同步

    @MainActor
    func syncCallerList() async {

        isLoading = true
        status = "正在連線至伺服器..."

        defer {
            isLoading = false
        }

        guard let url = URL(
            string: "http://192.168.1.28:3001/api/caller-id/list"
        ) else {

            status = "API 網址錯誤"
            return
        }

        do {

            let (data, response) =
                try await URLSession.shared.data(from: url)

            guard let http =
                response as? HTTPURLResponse,
                http.statusCode == 200
            else {

                status = "伺服器回應錯誤"
                return
            }

            let result = try JSONDecoder().decode(
                CallerListResponse.self,
                from: data
            )

            guard result.success else {

                status = "資料庫查詢失敗"
                return
            }

            guard let folder = FileManager.default
                .containerURL(
                    forSecurityApplicationGroupIdentifier:
                        groupID
                )
            else {

                status = "無法取得 App Group 共享容器"
                return
            }

            let fileURL = folder.appendingPathComponent(
                "callerList.json"
            )

            try data.write(
                to: fileURL,
                options: .atomic
            )

            total = result.data.count

            do {

                try await CXCallDirectoryManager
                    .sharedInstance
                    .reloadExtension(
                        withIdentifier:
                            "com.aishield.CallerIDTest.CallerIDExtension"
                    )

                status = "同步成功！已更新來電辨識清單"

            } catch {

                status =
                    "資料已下載，但來電辨識更新失敗：\(error.localizedDescription)"
            }

        } catch {

            status = "同步失敗：\(error.localizedDescription)"
        }
    }
}

#Preview {
    ContentView()
}
