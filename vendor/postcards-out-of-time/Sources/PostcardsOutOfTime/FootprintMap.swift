import CoreText
import Metal
import UIKit

// 足迹：整屏一张摊开的地图。底下一排是从各处寄回来的明信片，拨到哪张，镜头就跟到哪儿，路也画到哪儿；拨得快就退远看全貌，停下来再落近。
// 图自己能拖、能捏、双击放大；点一处，底下那排跟过去；点正中那张明信片，展开信纸。「走一遍」是它自己一张张拨。

/// 走过的这些地方，理好、地名排成一张图（后台做）
struct FootprintRoad: @unchecked Sendable {
    struct Stop { var f: Footprint, sent: Double, art: String?, xy: CGPoint?, place = -1, thumb: UIImage? = nil }
    struct Place { var xy: CGPoint, stops: [Int] = [], name = "", us = false, size = CGSize.zero, uv = SIMD4<Float>(repeating: 0) }
    var stops: [Stop] = [], places: [Place] = [], n = 0  // 前 n 处在图上（按寄信先后），后面的不在人间
    var verts: MTLBuffer?, legs: [(Int, Int)] = [], atlas: MTLTexture?, sum = "", sub = "", night = false

    static func short(_ f: Footprint) -> String {
        let s = f.place.components(separatedBy: CharacterSet(charactersIn: "·,，"))[0].trimmingCharacters(in: .whitespaces)
        return s.isEmpty ? f.place : s
    }
    static func yr(_ y: Int?) -> String { y.map { $0 < 0 ? "前\(-$0)" : "\($0)" } ?? "" }
    static func ctrl(_ a: CGPoint, _ b: CGPoint) -> CGPoint {
        let dx = b.x - a.x
        let dy = b.y - a.y
        let l = max(hypot(dx, dy), 1e-3)
        var nx = -dy / l
        var ny = dx / l
        if ny > 0 {
            nx = -nx
            ny = -ny
        }
        let w = min(l * 0.16, 160)
        return CGPoint(x: (a.x + b.x) / 2 + nx * w, y: (a.y + b.y) / 2 + ny * w)
    }
    static func on(_ a: CGPoint, _ b: CGPoint, _ t: CGFloat) -> CGPoint {
        let c = ctrl(a, b)
        let u = 1 - t
        return CGPoint(x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y)
    }

    init(_ d: LetterBox, dir: URL, night nt: Bool, chart: MapRenderer, scale: CGFloat) {
        night = nt
        let by = Dictionary(uniqueKeysWithValues: d.letters.map { ($0.id, $0) })
        let a = d.foot.map { f -> Stop in
            let l = by[f.id]
            var p: CGPoint?
            if let g = f.geo, g.count == 2 { p = CGPoint(x: g[1] * 7.0710678, y: -g[0] * 10) }
            return Stop(f: f, sent: l?.sent ?? 0, art: l?.art, xy: p)
        }.sorted { $0.sent < $1.sent }
        let here = { (s: Stop) in s.xy != nil }
        stops = a.filter(here) + a.filter { !here($0) }
        n = a.filter(here).count
        var key: [String: Int] = [:]
        for i in 0..<n {
            let g = stops[i].f.geo!
            let k = String(format: "%.1f,%.1f", g[0], g[1])
            if key[k] == nil {
                key[k] = places.count
                places.append(Place(xy: stops[i].xy!))
            }
            let p = key[k]!
            places[p].stops.append(i)
            stops[i].place = p
            stops[i].xy = places[p].xy
        }
        for p in places.indices {
            places[p].name = places[p].stops.map { Self.short(stops[$0].f) }.min { $0.count < $1.count } ?? ""
            places[p].us = places[p].stops.contains { !stops[$0].f.us.isEmpty }
        }
        // 明信片小图
        let th = stops.indices.map { i -> URL? in LetterStore.local(dir, stops[i].art) }
        var out = [UIImage?](repeating: nil, count: stops.count)
        let lock = NSLock()
        DispatchQueue.concurrentPerform(iterations: stops.count) { i in
            guard let u = th[i], let c = RackArt.load(u, max: 420) else { return }
            let f = UIGraphicsImageRendererFormat()
            f.scale = scale
            f.opaque = true
            f.preferredRange = .standard
            let z = FootprintMapView.card
            let b = z.width * 0.032
            let im = UIGraphicsImageRenderer(size: z, format: f).image { x in
                UIColor(white: nt ? 0.94 : 1, alpha: 1).setFill()
                x.fill(CGRect(origin: .zero, size: z))
                let r = CGRect(origin: .zero, size: z).insetBy(dx: b, dy: b)
                let k = max(r.width / CGFloat(c.width), r.height / CGFloat(c.height))
                let s = CGSize(width: CGFloat(c.width) * k, height: CGFloat(c.height) * k)
                x.cgContext.clip(to: r)
                UIImage(cgImage: c).draw(in: CGRect(x: r.midX - s.width / 2, y: r.midY - s.height / 2, width: s.width, height: s.height))
            }
            let q = im.preparingForDisplay() ?? im
            lock.lock()
            out[i] = q
            lock.unlock()
        }
        for i in stops.indices { stops[i].thumb = out[i] }
        // 一程一程的路
        var v: [SIMD4<Float>] = []
        for i in 1..<max(n, 1) {
            let p = stops[i - 1].xy!
            let q = stops[i].xy!
            guard hypot(p.x - q.x, p.y - q.y) >= 1 else { continue }
            let o = v.count / 2 * 2
            let m = 56
            var len: CGFloat = 0
            var last = p
            for k in 0...m {
                let t = CGFloat(k) / CGFloat(m)
                let c = Self.on(p, q, t)
                let e = Self.on(p, q, min(1, t + 0.004))
                let b = Self.on(p, q, max(0, t - 0.004))
                let l = max(hypot(e.x - b.x, e.y - b.y), 1e-4)
                len += hypot(c.x - last.x, c.y - last.y)
                last = c
                v.append(SIMD4(Float(c.x), Float(c.y), Float(-(e.y - b.y) / l), Float((e.x - b.x) / l)))
                v.append(SIMD4(Float(len), Float(CGFloat(i - 1) + t), 0, 0))
            }
            legs.append((o, (m + 1) * 2))
        }
        if !v.isEmpty { verts = chart.dev.makeBuffer(bytes: v, length: v.count * 16) }
        // 地名：字外面留一圈纸色，压在线上也看得清
        let ink = nt ? RackArt.g(1, 0.92) : RackArt.hex("#22303a")
        let dim = nt ? RackArt.g(1, 0.5) : RackArt.hex("#6f7f86")
        let halo = nt ? RackArt.g(0, 1) : RackArt.hex("#fdfefd", 0.94)
        let A = 1400
        let H = 28 * Int(scale)
        var x = 0
        var y = 0
        var spots: [(Int, CTLine, CTLine, CGRect)] = []
        for p in places.indices {
            let s = places[p]
            let a = CTLineCreateWithAttributedString(RackArt.attr(s.name, RackArt.song(11.5 * scale), ink, kern: 0.6 * scale))
            let b = CTLineCreateWithAttributedString(
                RackArt.attr(
                    Set(s.stops.compactMap { stops[$0].f.year }).sorted().map { Self.yr($0) }.joined(separator: " · "), RackArt.song(9 * scale), dim,
                    kern: 0.3 * scale))
            let w = Int(ceil(CTLineGetTypographicBounds(a, nil, nil, nil) + CTLineGetTypographicBounds(b, nil, nil, nil) + 13 * scale))
            if x + w > A {
                x = 0
                y += H
            }
            spots.append((p, a, b, CGRect(x: x, y: y, width: w, height: H)))
            x += w + 4
        }
        let TH = y + H
        let c = RackArt.ctx(A, TH)
        for (p, a, b, r) in spots {
            let bx = r.minX + 4 * scale
            let by = CGFloat(TH) - r.maxY + 10 * scale
            let w1 = CTLineGetTypographicBounds(a, nil, nil, nil)
            for pass in 0..<2 {
                c.setLineJoin(.round)
                c.setLineWidth(3.4 * scale)
                c.setStrokeColor(halo)
                for (l, dx) in [(a, CGFloat(0)), (b, w1 + 4 * scale)] {
                    c.textPosition = CGPoint(x: bx + dx, y: by)
                    if pass == 0 {
                        for run in CTLineGetGlyphRuns(l) as! [CTRun] {
                            let k = CTRunGetGlyphCount(run)
                            var g = [CGGlyph](repeating: 0, count: k)
                            var q = [CGPoint](repeating: .zero, count: k)
                            CTRunGetGlyphs(run, CFRange(), &g)
                            CTRunGetPositions(run, CFRange(), &q)
                            let f = (CTRunGetAttributes(run) as NSDictionary)[kCTFontAttributeName] as! CTFont
                            for j in 0..<k {
                                if let o = CTFontCreatePathForGlyph(f, g[j], nil) {
                                    c.saveGState()
                                    c.translateBy(x: bx + dx + q[j].x, y: by + q[j].y)
                                    c.addPath(o)
                                    c.strokePath()
                                    c.restoreGState()
                                }
                            }
                        }
                    } else {
                        CTLineDraw(l, c)
                    }
                }
            }
            places[p].size = CGSize(width: r.width / scale, height: r.height / scale)
            places[p].uv = SIMD4(Float(r.minX) / Float(A), Float(r.minY) / Float(TH), Float(r.width) / Float(A), Float(r.height) / Float(TH))
        }
        atlas = c.makeImage().flatMap { MapRenderer.upload(chart.dev, $0) }
        // 上面一句
        let ys = stops.prefix(n).compactMap(\.f.year)
        let us = places.filter(\.us).count
        let z = { (y: Int) in RackText.current.year(y) }
        sum = RackText.current.places(places.count)
        if let a = ys.min(), let b = ys.max() { sum += "\n" + RackText.current.span(z(a), z(b)) }
        sub = [us > 0 ? RackText.current.together(us) : "", stops.count > n ? RackText.current.offMap(stops.count - n) : ""].filter { !$0.isEmpty }
            .joined(separator: " · ")
    }
}

@MainActor
final class FootprintMapView: UIView, UIGestureRecognizerDelegate, UIScrollViewDelegate {
    nonisolated static let card = CGSize(width: 132, height: 91)
    private let road: FootprintRoad, night: Bool, ink: UIColor, dim: UIColor, gold: UIColor, sheet: UIColor
    private let box = UIView(), gl: MapCanvas, chrome = UIView(), top = CAGradientLayer(), low = CAGradientLayer()
    private let sum = UILabel(), play = UIButton(type: .custom), all = UIButton(type: .custom), strip = UIScrollView(), name = UILabel(),
        era = UILabel(), us = UILabel(), more = UIButton(type: .custom), under = UIView()
    private var cells: [UIControl] = [], xs: [CGFloat] = []
    var onRead: ((String, CGRect) -> Void)?, onRest: ((String) -> Void)?

    init(_ r: FootprintRoad, chart: MapRenderer) {
        road = r
        night = r.night
        gl = MapCanvas(chart)
        ink = r.night ? UIColor(white: 1, alpha: 0.92) : UIColor(red: 0.13, green: 0.19, blue: 0.23, alpha: 1)
        dim = ink.withAlphaComponent(0.56)
        gold = r.night ? UIColor(red: 0.86, green: 0.74, blue: 0.53, alpha: 1) : UIColor(red: 0.69, green: 0.53, blue: 0.28, alpha: 1)
        sheet = r.night ? .black : UIColor(red: 0.985, green: 0.993, blue: 0.993, alpha: 1)
        side = r.places.map { _ in (-1, -1, 0) }
        super.init(frame: .zero)
        box.clipsToBounds = true
        addSubview(box)
        box.addSubview(gl)
        chrome.alpha = 0
        addSubview(chrome)
        build()
    }
    required init?(coder: NSCoder) { fatalError() }

    private func build() {
        for (g, a, b) in [(top, 0.96, 0.0), (low, 0.0, 0.97)] {
            g.colors = [a, (a + b) * 0.62, b].map { sheet.withAlphaComponent($0).cgColor }
            chrome.layer.addSublayer(g)
        }
        let ps = NSMutableParagraphStyle()
        ps.lineSpacing = 5
        let t = NSMutableAttributedString(string: road.sum, attributes: [.font: letterFont(14), .foregroundColor: ink, .paragraphStyle: ps])
        if !road.sub.isEmpty {
            t.append(NSAttributedString(string: "\n" + road.sub, attributes: [.font: letterFont(11.5), .foregroundColor: dim, .paragraphStyle: ps]))
        }
        sum.attributedText = t
        sum.numberOfLines = 0
        chrome.addSubview(sum)
        for (b, s) in [(play, RackText.current.walk), (all, RackText.current.wholeMap)] {
            title(b, s)
            chrome.addSubview(b)
        }
        play.addAction(
            UIAction { [weak self] _ in
                guard let s = self else { return }
                s.walk0 != nil ? s.halt() : s.walk()
            }, for: .touchUpInside)
        all.addAction(
            UIAction { [weak self] _ in
                guard let s = self else { return }
                s.halt()
                s.follow = false
                s.fly(s.whole, 0.9)
            }, for: .touchUpInside)
        strip.showsHorizontalScrollIndicator = false
        strip.decelerationRate = .fast
        strip.clipsToBounds = false
        strip.contentInsetAdjustmentBehavior = .never
        strip.alwaysBounceHorizontal = true
        strip.delegate = self
        chrome.addSubview(strip)
        var x: CGFloat = 0
        for (i, s) in road.stops.enumerated() {
            if i > 0 { x += Self.card.width + (i == road.n ? 34 : 12) }
            xs.append(x)
            let c = UIControl(frame: CGRect(origin: CGPoint(x: x, y: 0), size: Self.card))
            c.layer.contents = s.thumb?.cgImage
            c.layer.isOpaque = true
            c.accessibilityLabel = s.f.place
            c.isAccessibilityElement = true
            if !night {
                c.layer.shadowOpacity = 0.16
                c.layer.shadowRadius = 7
                c.layer.shadowOffset = CGSize(width: 0, height: 5)
                c.layer.shadowColor = UIColor(red: 0.15, green: 0.22, blue: 0.3, alpha: 1).cgColor
                c.layer.shadowPath = CGPath(rect: c.bounds, transform: nil)
            }
            c.addAction(
                UIAction { [weak self] _ in
                    guard let m = self else { return }
                    m.halt()
                    if i == m.cur { m.read() } else { m.go(i) }
                }, for: .touchUpInside)
            strip.addSubview(c)
            cells.append(c)
        }
        for l in [name, era, us] {
            l.textAlignment = .center
            chrome.addSubview(l)
        }
        name.font = letterFont(16)
        name.textColor = ink
        era.font = letterFont(11.5)
        era.textColor = dim
        us.font = letterFont(11.5)
        us.textColor = gold
        more.setAttributedTitle(
            NSAttributedString(string: RackText.current.unfold, attributes: [.font: letterFont(13.5), .foregroundColor: ink, .kern: 2]), for: .normal)
        under.backgroundColor = gold
        under.isUserInteractionEnabled = false
        more.addSubview(under)
        more.addAction(
            UIAction { [weak self] _ in
                self?.halt()
                self?.read()
            }, for: .touchUpInside)
        chrome.addSubview(more)
        let pan = UIPanGestureRecognizer(target: self, action: #selector(onPan(_:)))
        let pin = UIPinchGestureRecognizer(target: self, action: #selector(onPinch(_:)))
        let two = UITapGestureRecognizer(target: self, action: #selector(onTwo(_:)))
        let tap = UITapGestureRecognizer(target: self, action: #selector(onTap(_:)))
        two.numberOfTapsRequired = 2
        pan.maximumNumberOfTouches = 2
        tap.require(toFail: two)
        hands = [pan, pin, two, tap]
        for g in hands {
            g.delegate = self
            addGestureRecognizer(g)
        }
    }
    private var hands: [UIGestureRecognizer] = []
    /// 按钮多宽：照字量，换了语言也放得下
    private static func width(_ s: String, _ p: CGFloat, _ kern: CGFloat) -> CGFloat {
        ceil(NSAttributedString(string: s, attributes: [.font: letterFont(p), .kern: kern]).size().width) + 4
    }
    private func title(_ b: UIButton, _ s: String) {
        b.setAttributedTitle(NSAttributedString(string: s, attributes: [.font: letterFont(12.5), .foregroundColor: ink, .kern: 1]), for: .normal)
    }
    private var sized = CGSize.zero, inset: CGFloat = 0
    /// 宽屏：左边被侧栏盖着多宽
    var lead: CGFloat = 0 {
        didSet {
            if lead != oldValue {
                sized = .zero
                setNeedsLayout()
            }
        }
    }
    private var wide: Bool { bounds.width > bounds.height }
    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.width > 10 else { return }
        let W = bounds.width - lead
        let X = lead
        let H = bounds.height
        let st = wide ? 30 : max(safeAreaInsets.top, 44)
        let sb = max(safeAreaInsets.bottom, wide ? 8 : 12)
        let m: CGFloat = wide ? 36 : 24
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        chrome.frame = bounds
        if gate == nil { box.frame = bounds }
        gl.bounds = bounds
        place()
        let aw = Self.width(RackText.current.wholeMap, 12.5, 1)
        let pw = max(Self.width(RackText.current.walk, 12.5, 1), Self.width(RackText.current.stop, 12.5, 1))
        let tw = W - 2 * m - aw - pw - 34
        let sh = sum.sizeThatFits(CGSize(width: tw, height: 99)).height
        sum.frame = CGRect(x: X + m, y: st + 12, width: tw, height: sh)
        all.frame = CGRect(x: X + W - m - aw, y: st + 4, width: aw, height: 34)
        play.frame = CGRect(x: all.frame.minX - pw - 16, y: st + 4, width: pw, height: 34)
        let yb = H - sb - 44
        let ys = yb - 64 - 12 - Self.card.height
        let uw = Self.width(RackText.current.unfold, 13.5, 2)
        more.frame = CGRect(x: X + (W - uw) / 2 - 24, y: yb, width: uw + 48, height: 40)
        under.frame = CGRect(x: 24, y: 32, width: uw - 2, height: 0.75)
        name.frame = CGRect(x: X + m, y: yb - 62, width: W - 2 * m, height: 22)
        era.frame = CGRect(x: X + m, y: yb - 39, width: W - 2 * m, height: 16)
        us.frame = CGRect(x: X + m, y: yb - 21, width: W - 2 * m, height: 16)
        let th = st + sh + (wide ? 64 : 76)
        top.frame = CGRect(x: 0, y: 0, width: X + W, height: th)
        top.colors = [0.97, 0.88, 0.0].map { sheet.withAlphaComponent($0).cgColor }
        top.locations = [0, NSNumber(value: Double((st + 10 + sh) / th)), 1]  // 先托住左上角那几行字，字底下再淡掉，海岸线不从字里穿过去
        low.frame = CGRect(x: 0, y: ys - 60, width: X + W, height: H - ys + 60)
        CATransaction.commit()
        if sized != bounds.size {
            sized = bounds.size
            inset = (W - Self.card.width) / 2
            strip.frame = CGRect(x: X, y: ys, width: W, height: Self.card.height)
            strip.contentSize = CGSize(width: (xs.last ?? 0) + Self.card.width, height: Self.card.height)
            strip.contentInset = UIEdgeInsets(top: 0, left: inset, bottom: 0, right: inset)
            room = CGRect(x: X, y: st + sh + 18, width: W, height: ys - 12 - st - sh - 18)
            let n = max(0, road.n - 1)
            if !xs.isEmpty {
                strip.contentOffset = CGPoint(x: xs[n] - inset, y: 0)
                cur = -1
                moved()
            }
            let p = pts
            let eu = p.filter { $0.x > -260 && $0.x < 260 && $0.y < -340 }
            V = fit(eu.count > 2 ? eu : p, 30)
            label(true)
            draw()
        }
    }
    private func place() { gl.center = CGPoint(x: bounds.midX - box.frame.minX, y: bounds.midY - box.frame.minY) }
    /// 左边缘往右划是退出去，图和那排明信片都让它先
    func yield(to e: UIGestureRecognizer) {
        for g in hands + (strip.gestureRecognizers ?? []) where g is UIPanGestureRecognizer { g.require(toFail: e) }
    }

    // MARK: 那排明信片

    private var cur = -1, t: CGFloat = 0, buzz = UISelectionFeedbackGenerator(), follow = false
    private func at(_ x: CGFloat) -> CGFloat {
        guard xs.count > 1 else { return 0 }
        if x <= xs[0] { return 0 }
        for i in 1..<xs.count where x <= xs[i] { return CGFloat(i - 1) + (x - xs[i - 1]) / (xs[i] - xs[i - 1]) }
        return CGFloat(xs.count - 1)
    }
    private func x(_ t: CGFloat) -> CGFloat {
        let i = min(xs.count - 1, max(0, Int(t)))
        let j = min(xs.count - 1, i + 1)
        return xs[i] + (xs[j] - xs[i]) * (t - CGFloat(i))
    }
    private func moved() {
        let o = strip.contentOffset.x + inset
        t = at(o)
        let c = o + Self.card.width / 2
        for (i, v) in cells.enumerated() {
            let d = abs(xs[i] + Self.card.width / 2 - c)
            if d < bounds.width {
                let k = 1 - 0.16 * min(1, d / 140)
                v.transform = CGAffineTransform(scaleX: k, y: k)
            }
        }
        let i = Int(t.rounded())
        guard i != cur, road.stops.indices.contains(i) else { return }
        if cur >= 0, strip.isDragging || strip.isDecelerating { buzz.selectionChanged() }
        cur = i
        let f = road.stops[i].f
        let e = (f.era ?? "").trimmingCharacters(in: .whitespaces)
        name.text = f.place
        let y = f.year.map { RackText.current.year($0) } ?? ""
        era.text = f.year != nil && !e.contains("\(abs(f.year!))") ? y + (e.isEmpty ? "" : " · " + e) : e
        var seen = Set<String>()
        let u = f.us.filter { seen.insert($0).inserted }
        us.text = u.isEmpty ? (i >= road.n ? RackText.current.nowhere : "") : RackText.current.togetherAt + u.joined(separator: "、")
        label(false)
    }
    func scrollViewDidScroll(_ s: UIScrollView) {
        guard sized != .zero else { return }
        moved()
        if s.isDragging || s.isDecelerating { follow = true }
        run()
    }
    func scrollViewWillBeginDragging(_ s: UIScrollView) {
        halt()
        flight = nil
        vel = .zero
        follow = true
        buzz.prepare()
    }
    func scrollViewWillEndDragging(_ s: UIScrollView, withVelocity v: CGPoint, targetContentOffset o: UnsafeMutablePointer<CGPoint>) {
        let want = o.pointee.x + inset
        if let b = xs.min(by: { abs($0 - want) < abs($1 - want) }) { o.pointee.x = b - inset }
    }
    func scrollViewDidEndDecelerating(_ s: UIScrollView) { rest() }
    func scrollViewDidEndDragging(_ s: UIScrollView, willDecelerate d: Bool) { if !d { rest() } }
    func scrollViewDidEndScrollingAnimation(_ s: UIScrollView) { rest() }
    private func rest() {
        guard road.stops.indices.contains(cur) else { return }
        onRest?(road.stops[cur].f.id)
    }
    private func read() {
        guard road.stops.indices.contains(cur) else { return }
        onRead?(road.stops[cur].f.id, cells[cur].convert(cells[cur].bounds, to: self))
    }
    /// 直接去某一处：镜头直飞，不沿路一站站过
    private func go(_ i: Int) {
        follow = false
        strip.setContentOffset(CGPoint(x: xs[i] - inset, y: 0), animated: true)
        if i < road.n { fly(near(CGFloat(i)), 0.9) } else { fly(whole, 0.9) }
    }

    // MARK: 镜头。room 是上下两头让开以后看得见的那块，镜头都对着它正中

    typealias View = (x: CGFloat, y: CGFloat, s: CGFloat)
    private var V: View = (0, -450, 0.5), room = CGRect(x: 0, y: 0, width: 300, height: 400)
    private var F: CGPoint { CGPoint(x: room.midX, y: room.midY) }
    private var pts: [CGPoint] { road.stops.prefix(road.n).map { $0.xy! } }
    private var smin: CGFloat { bounds.width / 2500 }
    private let smax: CGFloat = 3.2
    private func fit(_ p: [CGPoint], _ pad: CGFloat) -> View {
        guard let x0 = p.map(\.x).min(), let x1 = p.map(\.x).max(), let y0 = p.map(\.y).min(), let y1 = p.map(\.y).max() else { return V }
        return (
            (x0 + x1) / 2, (y0 + y1) / 2,
            min(wide ? 2.2 : 1.4, max(smin, min((room.width - pad * 2) / max(x1 - x0, 1), (room.height - pad * 2) / max(y1 - y0, 1))))
        )
    }
    private var whole: View { fit(pts, 26) }
    private func clamp(_ q: View) -> View {
        var v = q
        v.s = min(smax, max(smin, v.s))
        v.x = min(1180, max(-1180, v.x))
        v.y = min(420, max(-800, v.y))
        return v
    }
    private func scr(_ p: CGPoint) -> CGPoint { CGPoint(x: (p.x - V.x) * V.s + F.x, y: (p.y - V.y) * V.s + F.y) }
    private func unit(_ p: CGPoint) -> CGPoint { CGPoint(x: V.x + (p.x - F.x) / V.s, y: V.y + (p.y - F.y) / V.s) }
    private func spot(_ t: CGFloat) -> CGPoint {
        guard road.n > 0 else { return .zero }
        let u = min(CGFloat(road.n - 1), max(0, t))
        let i = min(road.n - 1, Int(u))
        let j = min(road.n - 1, i + 1)
        let a = road.stops[i].xy!
        let b = road.stops[j].xy!
        return a == b ? a : FootprintRoad.on(a, b, u - CGFloat(i))
    }
    /// 走在 t 这里该怎么看：站上近看，路上按这一程多远退开
    private func near(_ t: CGFloat) -> View {
        let u = min(CGFloat(road.n - 1), max(0, t))
        let i = min(road.n - 1, Int(u))
        let j = min(road.n - 1, i + 1)
        let f = u - CGFloat(i)
        let a = road.stops[i].xy!
        let b = road.stops[j].xy!
        let d = hypot(a.x - b.x, a.y - b.y)
        let s0: CGFloat = wide ? 1.6 : 1.15
        let s1 = min(s0, max(smin, room.width * 0.74 / max(d, 1)))
        let p = spot(u)
        let e = sin(.pi * f)
        let q = CGPoint(x: p.x + ((a.x + b.x) / 2 - p.x) * e * 0.5, y: p.y + ((a.y + b.y) / 2 - p.y) * e * 0.5)
        return (q.x, q.y, exp(log(s0) + (log(s1) - log(s0)) * e))
    }
    private func mix(_ a: View, _ b: View, _ k: CGFloat) -> View {
        (a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, exp(log(a.s) + (log(b.s) - log(a.s)) * k))
    }

    // MARK: 地名：要紧的先挑地方，四面找空；换边时淡出去再淡进来，不跳

    private var side: [(now: Int, want: Int, a: CGFloat)], labS: CGFloat = 0, labAt = CGPoint.zero
    private func off(_ k: Int, _ z: CGSize) -> CGPoint {
        [
            CGPoint(x: 5, y: -z.height / 2), CGPoint(x: -5 - z.width, y: -z.height / 2), CGPoint(x: -z.width / 2, y: -z.height + 4),
            CGPoint(x: -z.width / 2, y: -4),
        ][k]
    }
    private func label(_ force: Bool) {
        labS = V.s
        labAt = CGPoint(x: V.x, y: V.y)
        let d = road.places.map { scr($0.xy) }
        let me = road.stops.indices.contains(cur) ? road.stops[cur].place : -1
        var put: [CGRect] = []
        let rank = { (i: Int) -> Int in
            (i == me ? 9999 : 0) + (self.road.places[i].us ? 2000 : 0) + self.road.places[i].stops.count * 100 + (self.side[i].now >= 0 ? 50 : 0)
                + (self.road.places[i].stops.last ?? 0)
        }
        for i in d.indices.sorted(by: { rank($0) > rank($1) }) {
            let z = road.places[i].size
            var got = -1
            let ks = side[i].now >= 0 ? [side[i].now] + [0, 1, 2, 3].filter { $0 != side[i].now } : [0, 1, 2, 3]
            let seen = d[i].x > 0 && d[i].x < bounds.width && room.insetBy(dx: 0, dy: -10).contains(d[i])
            for k in ks {
                let o = off(k, z)
                let r = CGRect(x: d[i].x + o.x, y: d[i].y + o.y, width: z.width, height: z.height).insetBy(dx: 3, dy: 6)
                if seen, r.minX < lead + 3 || r.maxX > bounds.width - 3 { continue }
                if put.contains(where: { $0.intersects(r) })
                    || d.enumerated().contains(where: { $0.offset != i && r.insetBy(dx: -2, dy: -1).contains($0.element) })
                {
                    continue
                }
                got = k
                put.append(r)
                break
            }
            side[i].want = got
            if force {
                side[i].now = got
                side[i].a = got >= 0 ? 1 : 0
            }
        }
    }
    private func fade(_ dt: CGFloat) -> Bool {
        var busy = false
        for i in side.indices {
            if side[i].now != side[i].want {
                if side[i].a > 0 {
                    side[i].a = max(0, side[i].a - dt / 0.12)
                    busy = true
                } else {
                    side[i].now = side[i].want
                    busy = true
                }
            } else if side[i].now >= 0, side[i].a < 1 {
                side[i].a = min(1, side[i].a + dt / 0.18)
                busy = true
            }
        }
        return busy
    }

    private var grow: CGFloat = 0, growT: CFTimeInterval?, grown = false
    /// 这会儿的天光；变了就把纸重画一遍
    var sky = Daylight(Date()) { didSet { if sky != oldValue, link == nil, !isHidden { draw() } } }
    private var lit: SIMD4<Float> {
        let q =
            night
            ? (sky.moon ? sky.sun * SIMD3(0.8, 0.9, 1) : sky.sun * 0.5 + SIMD3(repeating: 0.5))
            : SIMD3<Float>(1, 0.998, 0.996) * 0.95 + sky.sun * 0.05
        return night ? SIMD4(q, (sky.moon ? 0.058 : 0.034) * sky.sunK) : SIMD4(q, 1)
    }
    private var shade4: SIMD4<Float> {
        let a = sky.air * (0.93 + 0.04 * sky.airK)
        let l = SIMD3(lit.x, lit.y, lit.z)
        let k = sky.moon ? sky.sunK * 0.5 : sky.sunK
        return SIMD4(l + (a - l) * (0.30 + 0.42 * k), 1)
    }
    private func draw() {
        guard sized != .zero else { return }
        func c(_ u: UIColor) -> SIMD4<Float> {
            var r: CGFloat = 0
            var g: CGFloat = 0
            var b: CGFloat = 0
            var a: CGFloat = 0
            u.getRed(&r, green: &g, blue: &b, alpha: &a)
            return SIMD4(Float(r), Float(g), Float(b), Float(a))
        }
        let gp = WindowLight.lay(sky)
        let go = min(min(CGFloat(max(0, road.n - 1)), t), grow)
        let R = 7 + 9 * max(0, min(1, (V.s - 0.2) / 0.9))
        let u = MapUniforms(
            view: SIMD4(Float(bounds.width), Float(bounds.height), Float(gl.layer.contentsScale), Float(V.s)),
            cam: SIMD4(Float(V.x), Float(V.y), Float(F.x), Float(F.y)), ink: night ? SIMD4(0.78, 0.80, 0.82, 0.72) : SIMD4(0.27, 0.43, 0.48, 0.92),
            paper: c(sheet), sea: night ? SIMD4(0.012, 0.020, 0.024, 1) : SIMD4(0.846, 0.930, 0.938, 1),
            soil: night ? SIMD4(0.022, 0.022, 0.024, 1) : SIMD4(1, 0.999, 0.994, 1), gold: c(gold),
            k: SIMD4(Float(R), Float(go), night ? 1 : 0, night ? 0 : 1), lit: lit, shade: shade4, gm: gp.m, go: gp.o, gw: gp.w)
        var sp: [MapSprite] = []
        let me = road.stops.indices.contains(cur) ? road.stops[cur].place : -1
        for (i, p) in road.places.enumerated() {
            let d = scr(p.xy)
            guard d.x > -160, d.x < bounds.width + 160, d.y > -30, d.y < bounds.height + 30 else { continue }
            let been = CGFloat(p.stops[0]) <= go + 0.02
            let r: CGFloat = 3.1
            sp.append(MapSprite(rect: SIMD4(Float(d.x - 6), Float(d.y - 6), 12, 12), uv: .zero, k: SIMD4(1, been ? 1 : 0.45, p.us ? 1 : 0, Float(r))))
            if side[i].now >= 0, side[i].a > 0 {
                let o = off(side[i].now, p.size)
                sp.append(
                    MapSprite(
                        rect: SIMD4(Float(d.x + o.x), Float(d.y + o.y), Float(p.size.width), Float(p.size.height)), uv: p.uv,
                        k: SIMD4(0, Float(side[i].a) * (been || i == me ? 1 : 0.5), 0, 0)))
            }
        }
        if road.n > 0, t < CGFloat(road.n) - 0.5 || grow < t {
            let d = scr(spot(go))
            for (k, z) in [(Float(2), Float(44)), (1, 14)] {
                sp.append(MapSprite(rect: SIMD4(Float(d.x) - z / 2, Float(d.y) - z / 2, z, z), uv: .zero, k: SIMD4(k, 1, k == 1 ? 1 : 0, 4.6)))
            }
        }
        gl.render(u, s: V.s, road: road.verts, legs: road.legs, atlas: road.atlas, sprites: sp)
    }

    // MARK: 动

    private var link: CADisplayLink?, last: CFTimeInterval = 0, flight: (a: View, b: View, t0: CFTimeInterval, dur: Double, dip: CGFloat)?,
        vel = CGPoint.zero, lastT: CGFloat = 0, pace: CGFloat = 0, walk0: CFTimeInterval?
    private var gate: (r: CGRect, open: Bool, t0: CFTimeInterval?, v: View, done: () -> Void)?
    private(set) var work: [Double] = []
    var gpu: [Double] { gl.gpu }
    private func fly(_ b: View, _ dur: Double) {
        let t = clamp(b)
        flight = (V, t, CACurrentMediaTime(), dur, min(0.5, max(0, hypot(t.x - V.x, t.y - V.y) * min(V.s, t.s) / max(1, bounds.width) * 0.4)))
        vel = .zero
        run()
    }
    private func run() {
        guard link == nil, window != nil else { return }
        let l = CADisplayLink(target: MapTicker(self), selector: #selector(MapTicker.tick))
        l.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        l.add(to: .main, forMode: .common)
        link = l
        last = CACurrentMediaTime()
        lastT = t
    }
    private func stop() {
        link?.invalidate()
        link = nil
        pace = 0
    }
    override func willMove(toWindow w: UIWindow?) {
        super.willMove(toWindow: w)
        if w == nil {
            halt()
            stop()
        }
    }
    /// 从折着的那张地图接过来：图对得上，纸从它那么大铺到整屏；leave 倒着来
    private func leaf(_ r: CGRect) -> View {
        let s = 1.5 * r.width / 1260
        return (120 - (r.minX + 0.46 * r.width - F.x) / s, -480 - (r.midY - F.y) / s, s)
    }
    func enter(_ r: CGRect, _ done: @escaping () -> Void) {
        layoutIfNeeded()
        gate = (r, true, nil, V, done)
        if !grown { grow = 0 }
        box.frame = r
        place()
        box.alpha = 0
        chrome.alpha = 0
        run()
    }
    func leave(_ r: CGRect, _ done: @escaping () -> Void) {
        halt()
        flight = nil
        follow = false
        vel = .zero
        gate = (r, false, nil, V, done)
        UIView.animate(withDuration: 0.16) { self.chrome.alpha = 0 }
        run()
    }
    fileprivate func tick() {
        let now = CACurrentMediaTime()
        let dt = CGFloat(min(0.05, max(0.001, now - last)))
        last = now
        var busy = false
        if let w = walk0 {
            let one = 1.95
            let e = max(0, now - w) / one
            let i = Int(e)
            let f = min(1, CGFloat((e - Double(i)) * one / 1.45))
            if i >= road.n - 1 {
                halt()
                follow = false
                fly(whole, 1.4)
            } else {
                follow = true
                strip.contentOffset.x = x(CGFloat(i) + f * f * (3 - 2 * f)) - inset
            }
            busy = true
        }
        if abs(t - lastT) > 1e-5 { busy = true }
        pace += ((t - lastT) / dt - pace) * min(1, dt / 0.09)
        lastT = t
        if let g0 = gate {
            if g0.t0 == nil { gate!.t0 = now - 0.008 }
            let g = gate!
            let q = min(1, CGFloat((now - g.t0!) / (g.open ? 0.62 : 0.46)))
            let e = 1 - pow(1 - q, 3)
            let k = g.open ? e : 1 - q * q * (3 - 2 * q)
            let B = bounds
            V = mix(leaf(g.r), g.v, k)
            box.frame = CGRect(
                x: g.r.minX + (B.minX - g.r.minX) * k, y: g.r.minY + (B.minY - g.r.minY) * k, width: g.r.width + (B.width - g.r.width) * k,
                height: g.r.height + (B.height - g.r.height) * k)
            place()
            box.alpha = g.open ? min(1, q / 0.16) : min(1, (1 - q) / 0.2)
            busy = true
            if q >= 1 {
                gate = nil
                if g.open {
                    box.frame = B
                    place()
                    UIView.animate(withDuration: 0.3) { self.chrome.alpha = 1 }
                    if !grown {
                        grown = true
                        growT = now + 0.05
                    }
                } else {
                    V = g.v
                }
                g.done()
            }
        } else if let f = flight {
            let t = min(1, CGFloat((now - f.t0) / f.dur))
            let e = t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2
            V = mix(f.a, f.b, e)
            V.s *= 1 - f.dip * sin(.pi * t)
            busy = true
            if t >= 1 { flight = nil }
        } else if follow, road.n > 0 {
            let over = max(0, min(1, (t - CGFloat(road.n - 1)) / 0.9))
            let v = max(0, min(1, (abs(pace) - 2.2) / 6))
            let far = max(over, v * v * (3 - 2 * v))
            let g = clamp(mix(near(t), whole, far))
            let k = 1 - exp(-dt * (walk0 != nil ? 9 : 7.5))
            let o = V
            V = mix(V, g, k)
            if abs(o.x - V.x) * V.s + abs(o.y - V.y) * V.s + abs(log(o.s / V.s)) * 100 > 0.02 {
                busy = true
            } else if !strip.isDragging, !strip.isDecelerating, walk0 == nil {
                V = g
                follow = false
            }
        } else if hypot(vel.x, vel.y) > 12 {
            let k = pow(0.92, dt * 60)
            vel.x *= k
            vel.y *= k
            V.x -= vel.x * dt / V.s
            V.y -= vel.y * dt / V.s
            V = clamp(V)
            busy = true
        }
        if let g = growT {
            let e = max(0, min(1, (now - g) / 1.9))
            let n = CGFloat(max(0, road.n - 1))
            grow = n * CGFloat(1 - pow(1 - e, 2.2))
            busy = true
            if e >= 1 {
                growT = nil
                grow = .greatestFiniteMagnitude
            }
        }
        if abs(log(V.s / max(labS, 1e-3))) > 0.04 || (!busy && (V.x != labAt.x || V.y != labAt.y || V.s != labS))
            || hypot(V.x - labAt.x, V.y - labAt.y) * V.s > 90
        {
            label(false)
        }
        if fade(dt) { busy = true }
        draw()
        if work.count < 20000 { work.append((CACurrentMediaTime() - now) * 1000) }
        if !busy { stop() }
    }

    // MARK: 手

    override func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool { gate == nil }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith o: UIGestureRecognizer) -> Bool {
        hands.contains(g) && hands.contains(o) && !(g is UITapGestureRecognizer) && !(o is UITapGestureRecognizer)
    }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive t: UITouch) -> Bool {
        !(t.view is UIControl) && t.location(in: self).y < strip.frame.minY - 6
    }
    private func free() {
        halt()
        follow = false
        flight = nil
        vel = .zero
    }
    /// 滚轮：指着哪儿就往哪儿拉近
    func zoom(by k: CGFloat, at p: CGPoint) {
        guard gate == nil else { return }
        free()
        let u = unit(p)
        V.s = min(smax, max(smin, V.s * k))
        V.x = u.x - (p.x - F.x) / V.s
        V.y = u.y - (p.y - F.y) / V.s
        V = clamp(V)
        run()
    }
    func key(_ k: String) {
        switch k {
        case "left":
            halt()
            if cur > 0 { go(cur - 1) }
        case "right":
            halt()
            if cur + 1 < road.stops.count { go(cur + 1) }
        case "space", "return":
            halt()
            read()
        case "up": fly((V.x, V.y, V.s * 1.6), 0.35)
        case "down": fly((V.x, V.y, V.s / 1.6), 0.35)
        default: break
        }
    }
    @objc private func onPan(_ g: UIPanGestureRecognizer) {
        if g.state == .began { free() }
        let d = g.translation(in: self)
        g.setTranslation(.zero, in: self)
        V.x -= d.x / V.s
        V.y -= d.y / V.s
        V = clamp(V)
        if g.state == .ended { vel = g.velocity(in: self) }
        run()
    }
    @objc private func onPinch(_ g: UIPinchGestureRecognizer) {
        if g.state == .began { free() }
        guard g.numberOfTouches > 1 || g.state == .ended else { return }
        let p = g.location(in: self)
        let u = unit(p)
        V.s = min(smax, max(smin, V.s * g.scale))
        g.scale = 1
        if g.state != .ended {
            V.x = u.x - (p.x - F.x) / V.s
            V.y = u.y - (p.y - F.y) / V.s
        }
        V = clamp(V)
        run()
    }
    @objc private func onTwo(_ g: UITapGestureRecognizer) {
        free()
        let p = g.location(in: self)
        let u = unit(p)
        let s = min(smax, V.s * 2)
        fly((u.x - (p.x - F.x) / s, u.y - (p.y - F.y) / s, s), 0.42)
    }
    @objc private func onTap(_ g: UITapGestureRecognizer) {
        halt()
        let p = g.location(in: self)
        guard
            let i = road.places.indices.map({ ($0, hypot(scr(road.places[$0].xy).x - p.x, scr(road.places[$0].xy).y - p.y)) }).filter({ $0.1 < 28 })
                .min(by: { $0.1 < $1.1 })?.0
        else { return }
        let s = road.places[i].stops
        if let k = s.firstIndex(of: cur) { if s.count == 1 { read() } else { go(s[(k + 1) % s.count]) } } else { go(s.last!) }
    }
    private func walk() {
        guard road.n > 1 else { return }
        flight = nil
        vel = .zero
        growT = nil
        grow = .greatestFiniteMagnitude
        title(play, RackText.current.stop)
        strip.setContentOffset(CGPoint(x: xs[0] - inset, y: 0), animated: false)
        strip.alpha = 0
        UIView.animate(withDuration: 0.4) { self.strip.alpha = 1 }
        follow = true
        lastT = t
        walk0 = CACurrentMediaTime() + 0.9
        run()
    }
    private func halt() {
        guard walk0 != nil else { return }
        walk0 = nil
        title(play, RackText.current.walk)
        let i = Int(t.rounded())
        strip.setContentOffset(CGPoint(x: xs[i] - inset, y: 0), animated: true)
    }
}
@MainActor private final class MapTicker: NSObject {
    weak var v: FootprintMapView?
    init(_ v: FootprintMapView) { self.v = v }
    @objc func tick() { v?.tick() }
}
