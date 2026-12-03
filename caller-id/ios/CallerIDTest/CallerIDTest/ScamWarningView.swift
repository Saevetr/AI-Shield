
import SwiftUI

struct ScamWarningView: View {

    @Environment(\.dismiss) private var dismiss

    var reason: String
    var keywords: [String]
    var summary: String = ""
    var cloudAdvice: [String] = []
    var psychology: [String: Any] = [:]

    private let warningRed = Color(
        red: 0.82,
        green: 0.12,
        blue: 0.16
    )

    private let backgroundColor = Color(
        red: 1.0,
        green: 0.95,
        blue: 0.95
    )

    var body: some View {

        ZStack {

            backgroundColor
                .ignoresSafeArea()

            VStack(spacing: 12) {

                ScrollView {

                    VStack(spacing: 20) {

                        Text("麥騙 AI Shield｜即時防護")
                            .font(.subheadline)
                            .foregroundColor(.gray)

                        // 警告圖示
                        ZStack {

                            Circle()
                                .fill(warningRed.opacity(0.12))
                                .frame(width: 100, height: 100)

                            Image(systemName: "exclamationmark.shield.fill")
                                .font(.system(size: 48))
                                .foregroundColor(warningRed)
                        }

                        Text("疑似詐騙警告")
                            .font(.system(size: 32, weight: .bold))
                            .foregroundColor(warningRed)

                        Text("偵測到可疑訊息，請暫停金錢交易及敏感資料提供。")
                            .font(.system(size: 16))
                            .foregroundColor(warningRed)
                            .multilineTextAlignment(.center)

                        if let score = psychology["overallScore"] as? Int {
                            VStack(spacing: 14) {
                                Text("整體風險指數").font(.headline)
                                ZStack {
                                    Circle().stroke(warningRed.opacity(0.12), lineWidth: 12)
                                    Circle().trim(from: 0, to: CGFloat(min(100, max(0, score))) / 100)
                                        .stroke(warningRed, style: StrokeStyle(lineWidth: 12, lineCap: .round))
                                        .rotationEffect(.degrees(-90))
                                    VStack { Text("\(score)").font(.system(size: 42, weight: .bold)); Text("/ 100").font(.caption) }
                                }.frame(width: 125, height: 125)
                                Text(["high": "高風險警告", "medium": "中風險警告", "low": "低風險"][psychology["riskLevel"] as? String ?? ""] ?? "資訊不足").font(.title2.bold())
                                Text("整體加權分數").font(.caption)
                                if psychology["strongEvidence"] as? Bool == true {
                                    Label("強烈風險線索：偵測到最高強度風險特徵", systemImage: "exclamationmark.triangle.fill").font(.subheadline)
                                }
                                Text(summary).font(.caption)
                            }.foregroundColor(warningRed).frame(maxWidth: .infinity).padding(18).background(Color.white).cornerRadius(16)
                            VStack(alignment: .leading, spacing: 14) {
                                Text("三大風險指標").font(.headline).foregroundColor(warningRed)
                                ForEach(Array((psychology["signals"] as? [[String: Any]] ?? []).enumerated()), id: \.offset) { entry in
                                    let signal = entry.element
                                    let value = signal["score"] as? Int ?? 0
                                    HStack { Text(signal["label"] as? String ?? ""); Spacer(); Text("\(value) / 100").foregroundColor(warningRed).bold() }
                                    ProgressView(value: Double(min(100, max(0, value))), total: 100).tint(warningRed)
                                }
                                Text("分數由 AI 辨識風險特徵後依權重計算，並非詐騙機率。").font(.caption).foregroundColor(.gray)
                            }.foregroundColor(.black).padding(18).background(Color.white).cornerRadius(16)
                        } else {
                            Text(summary).font(.headline).foregroundColor(warningRed)
                        }

                        // 警告原因
                        VStack(alignment: .leading, spacing: 12) {

                            Label(
                                "警告原因",
                                systemImage: "exclamationmark.bubble"
                            )
                            .font(.headline)
                            .foregroundColor(warningRed)

                            Text(reason)
                                .font(.system(size: 16))
                                .foregroundColor(.black)
                                .lineSpacing(5)
                                .fixedSize(
                                    horizontal: false,
                                    vertical: true
                                )
                        }
                        .frame(
                            maxWidth: .infinity,
                            alignment: .leading
                        )
                        .padding(18)
                        .background(Color.white)
                        .cornerRadius(16)

                        // 可疑關鍵字
                        if !keywords.isEmpty {

                            VStack(
                                alignment: .leading,
                                spacing: 12
                            ) {

                                Label(
                                    "可疑關鍵字",
                                    systemImage: "magnifyingglass"
                                )
                                .font(.headline)
                                .foregroundColor(warningRed)

                                LazyVGrid(
                                    columns: [
                                        GridItem(
                                            .adaptive(minimum: 95),
                                            spacing: 8
                                        )
                                    ],
                                    alignment: .leading,
                                    spacing: 8
                                ) {

                                    ForEach(
                                        keywords,
                                        id: \.self
                                    ) { keyword in

                                        Text(keyword)
                                            .font(.system(
                                                size: 15,
                                                weight: .medium
                                            ))
                                            .foregroundColor(warningRed)
                                            .padding(.vertical, 10)
                                            .frame(maxWidth: .infinity)
                                            .background(
                                                warningRed.opacity(0.1)
                                            )
                                            .cornerRadius(8)
                                    }
                                }
                            }
                            .padding(18)
                            .background(Color.white)
                            .cornerRadius(16)
                        }

                        // 安全防護建議
                        VStack(alignment: .leading, spacing: 14) {

                            Label(
                                "安全防護建議",
                                systemImage: "checkmark.shield.fill"
                            )
                            .font(.headline)
                            .foregroundColor(.green)

                            ForEach(
                                protectionAdvice,
                                id: \.self
                            ) { advice in

                                HStack(
                                    alignment: .top,
                                    spacing: 10
                                ) {

                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundColor(.green)

                                    Text(advice)
                                        .font(.system(size: 15))
                                        .foregroundColor(.black)
                                        .fixedSize(
                                            horizontal: false,
                                            vertical: true
                                        )

                                    Spacer(minLength: 0)
                                }
                            }
                        }
                        .frame(
                            maxWidth: .infinity,
                            alignment: .leading
                        )
                        .padding(18)
                        .background(Color.white)
                        .cornerRadius(16)
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 44)
                    .padding(.bottom, 10)
                }

                // 關閉警告按鈕
                Button {

                    dismiss()

                } label: {

                    Text("我知道了")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundColor(.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 16)
                        .background(warningRed)
                        .cornerRadius(14)
                }
                .padding(.horizontal, 20)

                Text("提高警覺，守護您的財產安全")
                    .font(.caption)
                    .foregroundColor(.gray)
                    .padding(.bottom, 8)
            }
        }
        .preferredColorScheme(.light)
    }

    // 依照命中的關鍵字提供防護建議
    private var protectionAdvice: [String] {
        if !cloudAdvice.isEmpty { return cloudAdvice }

        var advice: [String] = []

        if keywords.contains("保證獲利")
            || keywords.contains("穩賺不賠")
            || keywords.contains("投資平台") {

            advice.append(
                "勿相信保證獲利或零風險的投資承諾。"
            )

            advice.append(
                "請透過官方管道查證投資平台是否合法。"
            )
        }

        if keywords.contains("匯款") {

            advice.append(
                "確認對方身分前，請勿進行匯款或轉帳。"
            )
        }

        if keywords.contains("驗證碼") {

            advice.append(
                "請勿將簡訊驗證碼或帳號密碼提供給他人。"
            )
        }

        if keywords.contains("解除分期") {

            advice.append(
                "請勿依照陌生客服指示操作 ATM 或網路銀行。"
            )
        }

        advice.append(
            "請勿提供個人及金融敏感資料。"
        )

        advice.append(
            "如有疑慮，請撥打165反詐騙專線。"
        )

        return advice
    }
}
