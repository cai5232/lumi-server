import CoreText
import UIKit

/// 页面上的字。换成别的语言，照着 `.english` 抄一份改就行 / Every word on the page. To add a language, copy `.english` and change it.
public struct RackText: Sendable {
    public var title = "Love Letters"
    public var unfold: String, walk: String, stop: String, wholeMap: String, enclosed: String, heart: String
    public var unopened: @Sendable (Int) -> String
    public var writing: String, onTheWay: @Sendable (Int) -> String, arrivesIn: @Sendable (_ minutes: Int) -> String
    public var envelopeLine: @Sendable (_ sent: String, _ arrived: String) -> String,
        sentLine: @Sendable (_ sent: String, _ arrived: String) -> String, tomorrow: String
    public var places: @Sendable (Int) -> String, span: @Sendable (_ from: String, _ to: String) -> String, together: @Sendable (Int) -> String,
        togetherAt: String, offMap: @Sendable (Int) -> String, nowhere: String
    public var outside: @Sendable (_ time: String) -> String
    public var year: @Sendable (Int) -> String, shortYear: @Sendable (Int) -> String
    public var unsupported: String, failed: String, cannotOpen: String, cannotRead: String

    public static let english = RackText(
        unfold: "Unfold the letter", walk: "Follow the route", stop: "Stop", wholeMap: "Whole map", enclosed: "Enclosed",
        heart: "Sealed before setting off",
        unopened: { "\($0) unopened" }, writing: "Still being written", onTheWay: { $0 > 1 ? "\($0) on the way" : "One on the way" },
        arrivesIn: { $0 <= 0 ? "Arriving now" : $0 >= 60 ? "in \($0 / 60) h \($0 % 60) min" : "in \($0) min" },
        envelopeLine: { "Sent \($0) · arrived \($1)" }, sentLine: { "Sent \($0) · reached you \($1)" }, tomorrow: "tomorrow ",
        places: { $0 == 1 ? "One place" : "\($0) places" }, span: { "from \($0) to \($1)" }, together: { "\($0) visited together" },
        togetherAt: "Also together · ", offMap: { "\($0) on no map" }, nowhere: "On no map",
        outside: { $0.isEmpty ? "" : "Outside · " + $0 }, year: { $0 < 0 ? "\(-$0) BCE" : "\($0)" }, shortYear: { $0 < 0 ? "\(-$0) BCE" : "\($0)" },
        unsupported: "This device cannot draw the rack", failed: "The mailbox did not open. Tap to try again.",
        cannotOpen: "This one will not open just now", cannotRead: "This one cannot be read just now")

    public static let chinese = RackText(
        unfold: "展开信纸", walk: "走一遍", stop: "停", wholeMap: "全图", enclosed: "随信", heart: "出发前，心里想的",
        unopened: { "没拆 \($0)" }, writing: "还在写一封", onTheWay: { $0 > 1 ? "\($0) 封在路上" : "一封在路上" },
        arrivesIn: { $0 <= 0 ? "这就到了" : "还有 " + ($0 >= 60 ? "\($0 / 60) 小时 " : "") + ($0 % 60 > 0 ? "\($0 % 60) 分" : "") },
        envelopeLine: { "\($0) 寄出 · \($1) 到" }, sentLine: { "寄于 \($0) · 到你手里 \($1)" }, tomorrow: "明天 ",
        places: { "走过 \($0) 个地方" }, span: { "从\($0)走到\($1)" }, together: { "\($0) 处一起去过" }, togetherAt: "一起去过 · ", offMap: { "\($0) 处不在地图上" },
        nowhere: "不在地图上",
        outside: { $0.isEmpty ? "" : "窗外 · " + $0 }, year: { $0 < 0 ? "公元前 \(-$0) 年" : "\($0) 年" }, shortYear: { $0 < 0 ? "前 \(-$0)" : "\($0)" },
        unsupported: "这台机器画不了架子", failed: "信箱没打开，点一下再试", cannotOpen: "这封信打不开，等会儿再试", cannotRead: "这封信读不到，等会儿再看")

    nonisolated(unsafe) static var current = RackText.english
    /// 信封上写「From A」「某某 缄」，落款只要名字 / "From A" on the envelope becomes "A" as a signature.
    static func signature(_ s: String) -> String {
        var t = s.trimmingCharacters(in: .whitespaces)
        for p in ["FROM ", "From ", "from "] where t.hasPrefix(p) { t = String(t.dropFirst(p.count)) }
        for e in [" 缄", "缄", " 寄"] where t.hasSuffix(e) { t = String(t.dropLast(e.count)) }
        return t
    }
}

/// 字体。默认用系统的衬线体；中文想要宋体，把字体放进 App，再把名字填在这儿。
/// Fonts. The system serif by default. Bundle your own and put its PostScript name here.
public struct RackFonts: Sendable {
    /// 信、邮戳、地图上的字 / Letters, postmarks, map labels.
    public var textName: String?
    /// 架子顶上那块牌子 / The sign on top of the rack.
    public var titleName: String?
    public init(text: String? = nil, title: String? = nil) {
        textName = text
        titleName = title
    }

    nonisolated(unsafe) static var current = RackFonts()
    private static func serif(_ size: CGFloat) -> UIFont {
        let f = UIFont.systemFont(ofSize: size, weight: .regular)
        return f.fontDescriptor.withDesign(.serif).map { UIFont(descriptor: $0, size: size) } ?? f
    }
    func text(_ s: CGFloat) -> CTFont { (textName.flatMap { UIFont(name: $0, size: s) } ?? Self.serif(s)) as CTFont }
    func title(_ s: CGFloat) -> CTFont { (titleName.flatMap { UIFont(name: $0, size: s) } ?? Self.serif(s)) as CTFont }
}

func letterFont(_ s: CGFloat) -> UIFont { RackFonts.current.text(s) as UIFont }

private func clock(_ ms: Double, _ format: String) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = format
    return f.string(from: Date(timeIntervalSince1970: ms / 1000))
}
func hourMinute(_ ms: Double) -> String { clock(ms, "HH:mm") }
func monthDay(_ ms: Double) -> String { clock(ms, "MM-dd") }
/// 今天只写几点，明天写「明天」，再远写日期 / Today: the hour. Tomorrow: "tomorrow". Otherwise the date.
func arrivalTime(_ ms: Double) -> String {
    let c = Calendar.current
    let d = Date(timeIntervalSince1970: ms / 1000)
    let k = c.dateComponents([.day], from: c.startOfDay(for: Date()), to: c.startOfDay(for: d)).day ?? 9
    return (k == 0 ? "" : k == 1 ? RackText.current.tomorrow : monthDay(ms) + " ") + hourMinute(ms)
}
