// Postcards Out of Time · https://github.com/lokilily/postcards-out-of-time · CC BY-NC 4.0: credit required, no commercial use 要署名，不能商用

import SwiftUI
import UIKit

/// 怎么用 / How it behaves.
public struct PostcardRackOptions: Sendable {
    public var text = RackText.english
    public var fonts = RackFonts()
    /// 读信时自动放随信的歌 / Start the song by itself when a letter is read.
    public var playsSongs = false
    /// 左边被侧栏盖住多宽，架子会摆在露出来的那块正中 / Width covered by a sidebar; the rack centres itself in what is left.
    public var leadingInset: CGFloat = 0
    /// 现在几点。光照着它走，换掉就能演示一整天 / The time the light follows. Replace it to play a whole day.
    public var clock: @Sendable () -> Date = { Date() }
    /// 太阳照哪儿的算：[纬度, 经度] / Where the sun is computed for.
    public var latitude = 35.68, longitude = 139.69
    /// 缓存分开放，多个信箱时各给一个名字 / Cache name, one per mailbox.
    public var cache = "default"
    public init() {}
}

/// SwiftUI：放进去就是一整页 / Drop it in and it fills the page.
///
///     PostcardRack(source: HTTPPostcardSource(base: URL(string: "http://localhost:8787")!))
///         .ignoresSafeArea()
public struct PostcardRack: UIViewRepresentable {
    private let source: any PostcardSource, options: PostcardRackOptions, reading: String?, onExit: (() -> Void)?, onSignInRequired: (() -> Void)?
    @Environment(\.colorScheme) private var scheme
    /// - Parameters:
    ///   - reading: 直接开到哪封（要拆过的）/ Go straight to this letter. It must be open already.
    ///   - onExit: 一层层退到头以后再退 / Called when there is nothing left to back out of.
    public init(
        source: any PostcardSource, options: PostcardRackOptions = .init(), reading: String? = nil, onExit: (() -> Void)? = nil,
        onSignInRequired: (() -> Void)? = nil
    ) {
        self.source = source
        self.options = options
        self.reading = reading
        self.onExit = onExit
        self.onSignInRequired = onSignInRequired
    }
    public func makeUIView(context: Context) -> PostcardRackView {
        let v = PostcardRackView(source: source, options: options, night: scheme == .dark)
        v.onExit = onExit
        v.onSignInRequired = onSignInRequired
        if let reading { v.read(reading) }
        return v
    }
    public func updateUIView(_ v: PostcardRackView, context: Context) {
        v.night = scheme == .dark
        v.leadingInset = options.leadingInset
        v.onExit = onExit
        v.onSignInRequired = onSignInRequired
    }
    public static func dismantleUIView(_ v: PostcardRackView, coordinator: ()) { v.stop() }
}

/// UIKit 版 / The UIKit view.
@MainActor
public final class PostcardRackView: UIView {
    private let options: PostcardRackOptions, store: LetterStore
    private var page: RackPage?, wants: String?
    public var onExit: (() -> Void)?, onSignInRequired: (() -> Void)?
    /// 纯黑的夜里那一套 / The pitch-dark look.
    public var night: Bool { didSet { if night != oldValue { page?.night = night } } }
    public var leadingInset: CGFloat { didSet { page?.lead = leadingInset } }

    public init(source: any PostcardSource, options: PostcardRackOptions = .init(), night: Bool = false) {
        self.options = options
        self.night = night
        leadingInset = options.leadingInset
        store = LetterStore(source, cache: options.cache)
        RackText.current = options.text
        RackFonts.current = options.fonts
        Daylight.lat = options.latitude
        Daylight.lon = options.longitude
        super.init(frame: .zero)
        backgroundColor = night ? .black : UIColor(red: 0.93, green: 0.94, blue: 0.96, alpha: 1)
    }
    public required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }
    public override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.width > 10, bounds.height > 10 else { return }
        if let page {
            page.frame = bounds
            return
        }
        let p = RackPage(store, RackPage.begin(store, night: night, size: bounds.size, at: options.clock()), night: night)
        p.clock = options.clock
        p.song.auto = options.playsSongs
        p.lead = leadingInset
        p.onExit = { [weak self] in self?.onExit?() }
        p.onLost = { [weak self] in self?.onSignInRequired?() }
        p.frame = bounds
        addSubview(p)
        page = p
        if let w = wants { p.show(w) }
        p.go()
    }
    /// 架子转到那张，抽出来，展开信纸 / Turn to that postcard, pick it up and unfold the letter.
    public func read(_ id: String) { if let page { page.show(id) } else { wants = id } }
    /// 往回退一层；已经在架子前了给 false / One step back. Returns false when already in front of the rack.
    @discardableResult public func back() -> Bool { page?.back() ?? false }
    /// 键盘：left right up down space return / Keyboard control.
    public func key(_ name: String) { page?.key(name) }
    /// 有新信了 / There may be new letters.
    public func refresh() { Task { await page?.refresh() } }
    /// 离开页面时叫一声：不画了，歌也停 / Call when leaving: stops drawing and sound.
    public func stop() { page?.rest() }
    /// 帧数：p50、p95、最长（毫秒）和现在的画质档 / Frame times in ms and the current quality level.
    public var frameReport: [String: Any]? { page?.perf }
}
