import ExpoModulesCore
import Foundation
import CryptoKit
import Security
import UIKit
import ReplayKit
import UserNotifications

public class ScreenProtectionView: ExpoView {
    private let picker = RPSystemBroadcastPickerView(
        frame: CGRect(x: 0, y: 0, width: 50, height: 44)
    )

    public required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)

        picker.preferredExtension =
            "com.fishball0.x0.myuiapp.ScamScreenDetection"

        picker.showsMicrophoneButton = false
        picker.tintColor = UIColor(
            red: 0.28,
            green: 0.48,
            blue: 0.38,
            alpha: 1
        )

        addSubview(picker)
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        picker.frame = bounds
    }
}

public class ScreenProtectionModule: Module {
    public func definition() -> ModuleDefinition {
        Name("ScreenProtection")

        View(ScreenProtectionView.self) {}

        AsyncFunction("deviceCredential") { () -> [String: String] in
            guard let d = UserDefaults(suiteName: "group.com.fishball0.x0.myuiapp") else { return [:] }
            var key = d.string(forKey: "screenDeviceKey") ?? ""
            if key.count != 64 {
                var bytes = [UInt8](repeating: 0, count: 32)
                let status = bytes.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) }
                guard status == errSecSuccess else { return [:] }
                key = bytes.map { String(format: "%02x", $0) }.joined()
                d.set(key, forKey: "screenDeviceKey")
            }
            let fingerprint = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
            return ["key": key, "fingerprint": fingerprint]
        }
        AsyncFunction("copyApprovalID") { (value: String) in
            DispatchQueue.main.async { UIPasteboard.general.string = value }
        }
        AsyncFunction("setCloudSession") { (token: String, expiry: Double) in
            guard let d = UserDefaults(suiteName: "group.com.fishball0.x0.myuiapp") else { return false }
            d.set(token, forKey: "screenSessionToken")
            d.set(expiry, forKey: "screenSessionExpiry")
            d.set(!token.isEmpty && expiry > Date().timeIntervalSince1970 * 1000, forKey: "cloudAnalysisEnabledV2")
            return true
        }
        AsyncFunction("getStatus") { () -> Bool in
            let defaults = UserDefaults(
                suiteName: "group.com.fishball0.x0.myuiapp"
            )
            return (defaults?.bool(forKey: "screenProtectionActive") ?? false)
                && Date().timeIntervalSince1970 - (defaults?.double(forKey: "screenHeartbeat") ?? 0) < 20
        }

        AsyncFunction("diagnostic") { () -> String in
            let d = UserDefaults(suiteName: "group.com.fishball0.x0.myuiapp")
            let local = d?.string(forKey: "screenDiagnostic") ?? "尚未收到廣播紀錄"
            let cloud = d?.string(forKey: "screenCloudDiagnostic") ?? "尚未進行雲端分析"
            let enabled = d?.bool(forKey: "cloudAnalysisEnabledV2") ?? false
            let expiry = d?.double(forKey: "screenSessionExpiry") ?? 0
            let valid = expiry > Date().timeIntervalSince1970 * 1000
            return "本機：\(local)\n雲端：\(cloud)\n雲端啟用：\(enabled)\n授權有效：\(valid)"
        }
        AsyncFunction("testNotification") { (promise: Promise) in
            let center = UNUserNotificationCenter.current()
            center.getNotificationSettings { settings in
                guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else {
                    promise.reject("DENIED", "請先允許通知")
                    return
                }
                let content = UNMutableNotificationContent()
                content.title = "AI Shield 防詐警告（測試）"
                content.body = "這是本機通知測試，並非真實詐騙分析。"
                content.categoryIdentifier = "SCAM_WARNING"
                content.sound = .default
                content.userInfo = ["type": "scam_warning", "reason": "本機通知測試", "keywords": ["測試"], "summary": "測試通知｜無 AI 分數"]
                center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: 5, repeats: false))) { error in
                    if let error = error { promise.reject("TEST_ERROR", error.localizedDescription) }
                    else { promise.resolve(true) }
                }
            }
        }
        AsyncFunction("requestNotifications") {
            (promise: Promise) in

            UNUserNotificationCenter.current()
                .requestAuthorization(
                    options: [.alert, .sound, .badge]
                ) { granted, error in

                    if let error = error {
                        promise.reject(
                            "NOTIFICATION_ERROR",
                            error.localizedDescription
                        )
                    } else {
                        promise.resolve(granted)
                    }
                }
        }
    }
}
