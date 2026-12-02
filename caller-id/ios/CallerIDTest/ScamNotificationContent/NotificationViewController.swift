
import UIKit
import UserNotifications
import UserNotificationsUI

class NotificationViewController: UIViewController,
    UNNotificationContentExtension {

    @IBOutlet var label: UILabel?

    private let keywordLabel = UILabel()
    private let reasonLabel = UILabel()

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
            reasonTitle,
            reasonLabel,
            keywordTitle,
            keywordLabel,
            adviceTitle,
            advice
        ])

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

        reasonLabel.text = info["reason"] as? String
            ?? "偵測到疑似詐騙相關文字。"

        keywordLabel.text = keywords.isEmpty
            ? "尚未提供關鍵字資訊"
            : keywords.joined(separator: "、")

        view.setNeedsLayout()
        view.layoutIfNeeded()

        preferredContentSize = CGSize(
            width: view.bounds.width,
            height: 460
        )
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
