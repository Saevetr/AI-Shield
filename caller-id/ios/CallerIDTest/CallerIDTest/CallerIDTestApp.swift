
import SwiftUI
import UIKit
import UserNotifications
import Combine

final class AppDelegate: NSObject,
    UIApplicationDelegate,
    UNUserNotificationCenterDelegate,
    ObservableObject {

    @Published var showScamWarning = false

    // 儲存實際警告內容
    @Published var warningPsychology: [String: Any] = [:]
    @Published var warningReason = ""
    @Published var warningSummary = ""
    @Published var warningAdvice: [String] = []
    @Published var warningKeywords: [String] = []

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions:
        [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {

        let center = UNUserNotificationCenter.current()

        center.delegate = self

        let viewAction = UNNotificationAction(
            identifier: "VIEW_SCAM_WARNING",
            title: "查看完整警告",
            options: [.foreground]
        )

        let scamCategory = UNNotificationCategory(
            identifier: "SCAM_WARNING",
            actions: [viewAction],
            intentIdentifiers: [],
            options: []
        )

        center.getNotificationCategories { categories in

            var updatedCategories = categories.filter {
                $0.identifier != "SCAM_WARNING"
            }

            updatedCategories.insert(scamCategory)

            center.setNotificationCategories(
                updatedCategories
            )
        }

        return true
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler:
        @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound, .list])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler:
        @escaping () -> Void
    ) {

        let content = response.notification.request.content

        let isScamWarning =
            content.categoryIdentifier == "SCAM_WARNING"
            || content.userInfo["type"] as? String == "scam_warning"
            || content.title.contains("防詐警告")

        let shouldOpen =
            response.actionIdentifier == "VIEW_SCAM_WARNING"
            || response.actionIdentifier ==
                UNNotificationDefaultActionIdentifier

        if isScamWarning && shouldOpen {

            let reason =
                content.userInfo["reason"] as? String
                ?? "偵測到疑似詐騙訊息，請提高警覺。"

            let keywords =
                content.userInfo["keywords"] as? [String]
                ?? []

            DispatchQueue.main.async {

                self.warningPsychology = content.userInfo["psychology"] as? [String: Any] ?? [:]
                self.warningReason = reason
                self.warningSummary = content.userInfo["summary"] as? String ?? "本機防護"
                self.warningAdvice = content.userInfo["advice"] as? [String] ?? []
                self.warningKeywords = keywords

                self.showScamWarning = true
            }
        }

        completionHandler()
    }
}

@main
struct CallerIDTestApp: App {

    @UIApplicationDelegateAdaptor(AppDelegate.self)
    var appDelegate

    var body: some Scene {

        WindowGroup {

            RootView(appDelegate: appDelegate)
        }
    }
}

struct RootView: View {

    @ObservedObject var appDelegate: AppDelegate

    var body: some View {

        ContentView()

            .fullScreenCover(
                isPresented: $appDelegate.showScamWarning
            ) {

                ScamWarningView(
                    reason: appDelegate.warningReason,
                    keywords: appDelegate.warningKeywords,
                    summary: appDelegate.warningSummary,
                    cloudAdvice: appDelegate.warningAdvice,
                    psychology: appDelegate.warningPsychology
                )
            }
    }
}
