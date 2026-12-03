
import UIKit
import UserNotifications
import UserNotificationsUI

class NotificationViewController: UIViewController,
    UNNotificationContentExtension {

    @IBOutlet var label: UILabel?

    private let keywordLabel = UILabel()
    private let reasonLabel = UILabel()
    private let summaryLabel = UILabel()
    private let adviceLabel = UILabel()
    private let riskStack = UIStackView()

    override func viewDidLoad() {
        super.viewDidLoad()

        label?.isHidden = true

        view.backgroundColor = .systemBackground

        let icon = UIImageView(
            image: UIImage(
                systemName: "exclamationmark.triangle.fill"
            )
        )

        icon.tintColor = .systemRed
        icon.contentMode = .scaleAspectFit
        icon.heightAnchor.constraint(
            equalToConstant: 45
        ).isActive = true

        let title = makeLabel(
            "疑似詐騙警告",
            size: 24,
            bold: true,
            color: .systemRed
        )
        title.textAlignment = .center

        let reasonTitle = makeLabel(
            "警告原因",
            size: 17,
            bold: true
        )

        reasonLabel.font = .systemFont(ofSize: 15)
        reasonLabel.numberOfLines = 0
        reasonLabel.textColor = .label

        let keywordTitle = makeLabel(
            "可疑關鍵字",
            size: 17,
            bold: true
        )

        keywordLabel.font = .boldSystemFont(ofSize: 16)
        keywordLabel.textColor = .systemRed
        keywordLabel.numberOfLines = 0

        let adviceTitle = makeLabel(
            "安全防護建議",
            size: 17,
            bold: true
        )

        let advice = makeLabel(
            "• 請勿輕易匯款\n• 請勿提供個人資料\n• 請先確認對方身分",
            size: 15
        )

        let stack = UIStackView(arrangedSubviews: [
            icon,
            title,
            summaryLabel,
            riskStack,
            reasonTitle,
            reasonLabel,
            keywordTitle,
            keywordLabel,
            adviceTitle,
            adviceLabel
        ])

        riskStack.axis = .vertical
        riskStack.spacing = 5
        summaryLabel.numberOfLines = 0
        summaryLabel.font = .boldSystemFont(ofSize: 14)
        adviceLabel.numberOfLines = 0
        adviceLabel.font = .systemFont(ofSize: 14)
        adviceLabel.text = advice.text
        stack.axis = .vertical
        stack.spacing = 10
        stack.translatesAutoresizingMaskIntoConstraints = false

        view.addSubview(stack)

        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(
                equalTo: view.topAnchor,
                constant: 16
            ),
            stack.leadingAnchor.constraint(
                equalTo: view.leadingAnchor,
                constant: 20
            ),
            stack.trailingAnchor.constraint(
                equalTo: view.trailingAnchor,
                constant: -20
            ),
            stack.bottomAnchor.constraint(
                lessThanOrEqualTo: view.bottomAnchor,
                constant: -16
            )
        ])
    }

    func didReceive(_ notification: UNNotification) {

        let info = notification.request.content.userInfo

        let keywords = info["keywords"] as? [String] ?? []

        summaryLabel.text = info["summary"] as? String ?? "本機防護"
        for item in riskStack.arrangedSubviews { riskStack.removeArrangedSubview(item); item.removeFromSuperview() }
        if let risk = info["psychology"] as? [String: Any], let score = risk["overallScore"] as? Int {
            let level = ["high": "高風險警告", "medium": "中風險警告", "low": "低風險"][risk["riskLevel"] as? String ?? ""] ?? "資訊不足"
            riskStack.addArrangedSubview(makeLabel("\(level)｜\(score) / 100", size: 20, bold: true, color: .systemRed))
            for signal in risk["signals"] as? [[String: Any]] ?? [] {
                guard let value = signal["score"] as? Int, let name = signal["label"] as? String else { continue }
                riskStack.addArrangedSubview(makeLabel("\(name)  \(value) / 100", size: 14, bold: true))
                let bar = UIProgressView(progressViewStyle: .default)
                bar.progress = Float(min(100, max(0, value))) / 100
                bar.progressTintColor = .systemRed
                riskStack.addArrangedSubview(bar)
            }
            if risk["strongEvidence"] as? Bool == true { riskStack.addArrangedSubview(makeLabel("⚠️ 強烈風險線索", size: 14, bold: true, color: .systemRed)) }
        }
        let advice = info["advice"] as? [String] ?? []
        adviceLabel.text = advice.isEmpty ? "請勿輕易匯款，請先確認對方身分。" : String(advice.prefix(1).joined().prefix(70))
        reasonLabel.text = String((info["reason"] as? String ?? "偵測到疑似詐騙相關文字。").prefix(100))

        keywordLabel.text = keywords.isEmpty
            ? "尚未提供關鍵字資訊"
            : keywords.prefix(4).joined(separator: "、")

        riskStack.isHidden =
            riskStack.arrangedSubviews.isEmpty

        view.setNeedsLayout()
        view.layoutIfNeeded()

        if let stack = view.subviews.first(
            where: { $0 is UIStackView }
        ) as? UIStackView {
            let width = max(view.bounds.width, 100)

            let size = stack.systemLayoutSizeFitting(
                CGSize(
                    width: width - 40,
                    height: UIView.layoutFittingCompressedSize.height
                ),
                withHorizontalFittingPriority: .required,
                verticalFittingPriority: .fittingSizeLevel
            )

            preferredContentSize = CGSize(
                width: width,
                height: size.height + 32
            )
        }
    }

    private func makeLabel(
        _ text: String,
        size: CGFloat,
        bold: Bool = false,
        color: UIColor = .label
    ) -> UILabel {

        let label = UILabel()
        label.text = text
        label.numberOfLines = 0
        label.textColor = color

        label.font = bold
            ? .boldSystemFont(ofSize: size)
            : .systemFont(ofSize: size)

        return label
    }
}
