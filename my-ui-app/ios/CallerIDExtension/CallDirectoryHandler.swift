import Foundation
import CallKit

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

class CallDirectoryHandler: CXCallDirectoryProvider {

    override func beginRequest(
        with context: CXCallDirectoryExtensionContext
    ) {
        context.delegate = self

        do {
            guard let folder = FileManager.default.containerURL(
                forSecurityApplicationGroupIdentifier:
                "group.com.fishball0.x0.myuiapp"
            ) else {
                throw NSError(
                    domain: "AIShield",
                    code: 1,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                        "無法取得共享容器"
                    ]
                )
            }

            let fileURL = folder.appendingPathComponent(
                "callerList.json"
            )

            var uniqueEntries: [Int64: String] = [:]
            if FileManager.default.fileExists(atPath: fileURL.path) {
                let data = try Data(contentsOf: fileURL)
                let result = try JSONDecoder().decode(CallerListResponse.self, from: data)
                for entry in result.data where entry.phoneNumber > 0 && entry.label != "AI Shield－測試來電" {
                    uniqueEntries[entry.phoneNumber] = entry.label
                }
            }
            let demo = UserDefaults(suiteName: "group.com.fishball0.x0.myuiapp")?.double(forKey: "callerDemoPhone") ?? 0
            if demo >= 886900000000 && demo <= 886999999999 && demo.rounded() == demo {
                let number = Int64(demo)
                if uniqueEntries[number] == nil { uniqueEntries[number] = "AI Shield－疑似詐騙（測試）" }
            }

            if context.isIncremental {
                context.removeAllIdentificationEntries()
            }

            for number in uniqueEntries.keys.sorted() {
                context.addIdentificationEntry(
                    withNextSequentialPhoneNumber: number,
                    label: uniqueEntries[number]!
                )
            }

            context.completeRequest()

        } catch {
            context.cancelRequest(withError: error)
        }
    }
}

extension CallDirectoryHandler:
    CXCallDirectoryExtensionContextDelegate {

    func requestFailed(
        for extensionContext: CXCallDirectoryExtensionContext,
        withError error: Error
    ) {
        print("來電辨識載入失敗：\(error)")
    }
}
