
import ExpoModulesCore
import Foundation
import CallKit

private struct CallerEntry: Codable {
    let phoneNumber: Int64
    let label: String
}

private struct CallerListResponse: Codable {
    let success: Bool
    let total: Int
    let updatedAt: String
    let data: [CallerEntry]
}

public class CallerIDModule: Module {

    private let appGroupID =
        "group.com.fishball0.x0.myuiapp"

    private let extensionID =
        "com.fishball0.x0.myuiapp.CallerIDExtension"

    private func getFileURL() throws -> URL {
        guard let folder = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
            throw NSError(
                domain: "AIShield",
                code: 1,
                userInfo: [
                    NSLocalizedDescriptionKey:
                        "無法取得 App Group 共享容器"
                ]
            )
        }

        return folder.appendingPathComponent("callerList.json")
    }

    public func definition() -> ModuleDefinition {

        Name("CallerID")

        AsyncFunction("setDemoPhone") { (number: Double) throws in
            guard number == 0 || (number >= 886900000000 && number <= 886999999999 && number.rounded() == number),
                  let defaults = UserDefaults(suiteName: self.appGroupID) else {
                throw NSError(domain: "AIShield", code: 3, userInfo: [NSLocalizedDescriptionKey: "測試號碼或共享容器無效"])
            }
            defaults.set(number, forKey: "callerDemoPhone")
        }

        // 檢查來電辨識啟用狀態
        AsyncFunction("getStatus") { (promise: Promise) in

            CXCallDirectoryManager.sharedInstance
                .getEnabledStatusForExtension(
                    withIdentifier: self.extensionID
                ) { status, error in

                    if let error = error {
                        promise.reject(
                            "STATUS_ERROR",
                            error.localizedDescription
                        )
                        return
                    }

                    switch status {
                    case .enabled:
                        promise.resolve("enabled")
                    case .disabled:
                        promise.resolve("disabled")
                    default:
                        promise.resolve("unknown")
                    }
                }
        }

        // 檢查共享容器
        AsyncFunction("checkAppGroup") { () -> Bool in
            return FileManager.default.containerURL(
                forSecurityApplicationGroupIdentifier:
                    self.appGroupID
            ) != nil
        }

        // 儲存已下載的電話名單
        AsyncFunction("saveCallerList") {
            (json: String) throws -> [String: Any] in

            let data = Data(json.utf8)

            let result = try JSONDecoder().decode(
                CallerListResponse.self,
                from: data
            )

            guard result.success,
                  result.total == result.data.count else {
                throw NSError(
                    domain: "AIShield",
                    code: 2,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "電話名單格式錯誤"
                    ]
                )
            }

            var uniqueEntries: [Int64: String] = [:]

            for entry in result.data {
                if entry.phoneNumber > 0 &&
                    !entry.label.trimmingCharacters(
                        in: .whitespacesAndNewlines
                    ).isEmpty {

                    uniqueEntries[entry.phoneNumber] =
                        entry.label
                }
            }

            let entries = uniqueEntries.keys.sorted().map {
                CallerEntry(
                    phoneNumber: $0,
                    label: uniqueEntries[$0]!
                )
            }

            let cleanedResult = CallerListResponse(
                success: true,
                total: entries.count,
                updatedAt: result.updatedAt,
                data: entries
            )

            let cleanedData = try JSONEncoder().encode(
                cleanedResult
            )

            let fileURL = try self.getFileURL()

            try cleanedData.write(
                to: fileURL,
                options: .atomic
            )

            return [
                "total": entries.count,
                "updatedAt": result.updatedAt
            ]
        }

        // 取得目前儲存的電話名單資訊
        AsyncFunction("getListInfo") {
            () throws -> [String: Any] in

            let fileURL = try self.getFileURL()

            guard FileManager.default.fileExists(
                atPath: fileURL.path
            ) else {
                return [
                    "total": 0,
                    "updatedAt": ""
                ]
            }

            let data = try Data(contentsOf: fileURL)

            let result = try JSONDecoder().decode(
                CallerListResponse.self,
                from: data
            )

            return [
                "total": result.data.count,
                "updatedAt": result.updatedAt
            ]
        }

        // 重新載入 iOS 來電辨識名單
        AsyncFunction("reloadExtension") {
            (promise: Promise) in

            CXCallDirectoryManager.sharedInstance
                .reloadExtension(
                    withIdentifier: self.extensionID
                ) { error in

                    if let error = error {
                        promise.reject(
                            "RELOAD_ERROR",
                            error.localizedDescription
                        )
                        return
                    }

                    promise.resolve(true)
                }
        }
    }
}
