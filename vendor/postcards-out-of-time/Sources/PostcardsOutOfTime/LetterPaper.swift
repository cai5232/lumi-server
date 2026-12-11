import UIKit

// 信纸。整封信在后台排好、一屏一屏画成图，摊开和滚动时主线程什么都不用画。
// 摊开：三折从半开一起打开；往右划收起。纸色照这封信挑的那种，兑得很浅；夜里纯黑。

struct EnclosedItem { var name: String, note: String }

/// 排好的一封信：每一块在哪儿、画什么
struct TypesetLetter: @unchecked Sendable {
    enum Ink {
        case text(NSAttributedString)
        case rule(UIColor)
        case image(UIImage, CGFloat)
    }
    var id: String, title: String, size: CGSize, paper: UIColor, blocks: [(CGRect, Ink)] = [], height: CGFloat = 0, scale: CGFloat, night: Bool
    private static let byEnv = [
        "east": "xuan", "song": "xuan", "ink": "xuan", "dunhuang": "xuan", "wa": "washi", "sakura": "washi", "lacquer": "washi", "papyrus": "papyrus",
        "greek": "papyrus", "victorian": "writing", "modern": "writing", "kraft": "writing", "nouveau": "writing", "deco": "writing",
        "herbarium": "writing", "north": "cold", "frost": "cold", "starmap": "cold",
    ]
    private static let tint = [
        "xuan": 0xf1e7d2, "washi": 0xf7f0e2, "vellum": 0xf2dfbb, "papyrus": 0xf3daa8, "writing": 0xf8f1e0, "cold": 0xe6ecf2, "peach": 0xf4d9cd,
        "sky": 0xd3e2e5, "bamboo": 0xdae2ce, "lotus": 0xe8d3dc, "apricot": 0xf8e4bd,
    ]

    init(_ d: Letter, night n: Bool, size z: CGSize, top: CGFloat, bottom: CGFloat, scale s: CGFloat, gifts: [(UIImage?, EnclosedItem)]) {
        id = d.id
        title = d.song.isEmpty ? "" : d.songTitle
        size = z
        scale = s
        night = n
        let key = Self.tint[d.letter] != nil ? d.letter : Self.byEnv[d.env.paper] ?? "vellum"
        let v = Self.tint[key]!
        func mix(_ k: Int, _ b: CGFloat) -> CGFloat { CGFloat(v >> k & 255) / 255 * 0.16 + b * 0.84 }  // 纸色只兑一点，白为主
        paper = n ? .black : UIColor(red: mix(16, 1), green: mix(8, 0.997), blue: mix(0, 0.99), alpha: 1)
        let ink = n ? UIColor(white: 1, alpha: 0.9) : UIColor(red: 0.15, green: 0.16, blue: 0.19, alpha: 1)
        let dim = ink.withAlphaComponent(n ? 0.5 : 0.55)
        let hair = ink.withAlphaComponent(0.16)
        let w = min(z.width - 60, 560)
        let x = (z.width - w) / 2
        var y = top + 22
        var out: [(CGRect, Ink)] = []
        func put(
            _ t: String, _ p: CGFloat, _ c: UIColor, gap: CGFloat, lead: CGFloat = 1.5, kern: CGFloat = 0.3, al: NSTextAlignment = .natural,
            indent: Bool = false, dx: CGFloat = 0
        ) {
            let q = NSMutableParagraphStyle()
            q.minimumLineHeight = p * lead
            q.maximumLineHeight = p * lead
            q.alignment = al
            if indent { q.firstLineHeadIndent = (p + kern) * 2 }
            q.lineBreakStrategy = []
            let a = NSAttributedString(
                string: t,
                attributes: [.font: letterFont(p), .foregroundColor: c, .kern: kern, .paragraphStyle: q, .baselineOffset: p * (lead - 1.2) / 4])
            let h = ceil(
                a.boundingRect(with: CGSize(width: w - dx, height: 99999), options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil).height)
            y += gap
            out.append((CGRect(x: x + dx, y: y, width: w - dx, height: h), .text(a)))
            y += h
        }
        func rule(_ gap: CGFloat) {
            y += gap
            out.append((CGRect(x: x, y: y, width: w, height: 1 / s), .rule(hair)))
        }
        out.append((CGRect(x: x - 4, y: y, width: 132, height: 84), .image(UIImage(cgImage: RackArt.postmark(d.env, night: n)), n ? 0.75 : 1)))
        y += 84
        put(d.place, 22, ink, gap: 18, lead: 1.4, kern: 1.5)
        let yr = d.year.map { RackText.current.year($0) }
        let era =
            d.year != nil && d.era.contains("\(abs(d.year!))") ? d.era : [yr, d.era.isEmpty ? nil : d.era].compactMap { $0 }.joined(separator: " · ")
        put([era, d.time].filter { !$0.isEmpty }.joined(separator: "\n"), 12.5, dim, gap: 8, lead: 1.65, kern: 0.4)
        rule(22)
        for (i, t) in d.body.components(separatedBy: "\n\n").map({ $0.trimmingCharacters(in: .whitespacesAndNewlines) }).filter({ !$0.isEmpty })
            .enumerated()
        {
            if t.count >= 3, t.allSatisfy({ "·.・ \u{3000}".contains($0) }) {
                put("· · ·", 14, dim, gap: 24, al: .center)
            } else {
                put(t, 16, ink, gap: i == 0 ? 24 : 15, lead: 1.95, al: .justified, indent: true)
            }
        }
        put(d.env.from.isEmpty ? "" : RackText.signature(d.env.from), 19, ink, gap: 30, al: .right)
        put(RackText.current.sentLine("\(monthDay(d.sent)) \(hourMinute(d.sent))", arrivalTime(d.arrive)), 11.5, dim, gap: 4, al: .right)
        if !gifts.isEmpty {
            rule(34)
            put(RackText.current.enclosed, 12, dim, gap: 18, kern: 2)
            for (im, g) in gifts {
                y += 14
                let y0 = y
                if let im { out.append((CGRect(x: x, y: y, width: 62, height: 62), .image(im, 1))) }
                put(g.name, 14.5, ink, gap: 6, dx: 80)
                put(g.note, 12.5, dim, gap: 3, dx: 80)
                y = max(y, y0 + 64)
            }
        }
        if !d.heart.isEmpty {
            rule(34)
            put(RackText.current.heart, 12, dim, gap: 18, kern: 2)
            for t in d.heart.components(separatedBy: "\n\n") where !t.isEmpty {
                put(t.trimmingCharacters(in: .whitespacesAndNewlines), 14, ink.withAlphaComponent(0.72), gap: 12, lead: 1.9)
            }
        }
        blocks = out
        height = max(z.height, y + 70 + bottom)
    }
    var pages: Int { Int(ceil(height / size.height)) }
    /// 第几屏画成一张图（哪条线程都行）
    func draw(_ k: Int) -> UIImage {
        let r = CGRect(x: 0, y: CGFloat(k) * size.height, width: size.width, height: min(size.height, height - CGFloat(k) * size.height))
        let f = UIGraphicsImageRendererFormat()
        f.scale = scale
        f.opaque = true
        f.preferredRange = .standard
        return UIGraphicsImageRenderer(size: r.size, format: f).image { c in
            paper.setFill()
            c.fill(CGRect(origin: .zero, size: r.size))
            c.cgContext.translateBy(x: 0, y: -r.minY)
            for (b, i) in blocks where b.insetBy(dx: 0, dy: -8).intersects(r) {
                switch i {
                case .text(let a): a.draw(with: b, options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
                case .rule(let u):
                    u.setFill()
                    c.fill(b)
                case .image(let im, let al):
                    let q = min(b.width / im.size.width, b.height / im.size.height)
                    let s = CGSize(width: im.size.width * q, height: im.size.height * q)
                    im.draw(
                        in: CGRect(
                            x: b.minX + (b.height == 62 ? (b.width - s.width) / 2 : 0), y: b.midY - s.height / 2, width: s.width, height: s.height),
                        blendMode: .normal, alpha: al)
                }
            }
        }
    }
}

@MainActor
final class LetterPaperView: UIView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
    private let s: TypesetLetter, scroll = UIScrollView(), page = UIView(), tune = UIButton(type: .custom), head = CAGradientLayer()
    private var tiles: [Int: UIImageView] = [:], asked = Set<Int>(), busy = false
    var onClose: (() -> Void)?, onTune: (() -> Void)?
    init(_ sheet: TypesetLetter, first: UIImage) {
        s = sheet
        super.init(frame: CGRect(origin: .zero, size: sheet.size))
        page.frame = bounds
        page.backgroundColor = s.paper
        addSubview(page)
        scroll.frame = bounds
        scroll.contentSize = CGSize(width: s.size.width, height: s.height)
        scroll.alwaysBounceVertical = true
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.showsVerticalScrollIndicator = false
        scroll.delegate = self
        scroll.isAccessibilityElement = true
        scroll.accessibilityLabel = s.blocks.compactMap {
            if case .text(let a) = $0.1 { return a.string }
            return nil
        }.joined(separator: "\n")
        if #available(iOS 26.0, *) {
            scroll.topEdgeEffect.isHidden = true
            scroll.bottomEdgeEffect.isHidden = true
        }
        page.addSubview(scroll)
        put(0, first)
        head.colors = [s.paper.cgColor, s.paper.cgColor, s.paper.withAlphaComponent(0).cgColor]
        head.locations = [0, 0.62, 1]
        head.frame = CGRect(x: 0, y: 0, width: s.size.width, height: (s.blocks.first?.0.minY ?? 76) + 4)
        page.layer.addSublayer(head)
        scroll.addSubview(tune)
        tune.frame = CGRect(x: s.size.width * 0.44, y: (s.blocks.first?.0.minY ?? 60) + 22, width: s.size.width * 0.56 - 30, height: 40)
        tune.addAction(UIAction { [weak self] _ in self?.onTune?() }, for: .touchUpInside)
        let p = UIPanGestureRecognizer(target: self, action: #selector(pan(_:)))
        p.delegate = self
        addGestureRecognizer(p)
        scroll.panGestureRecognizer.require(toFail: p)  // 信还在滑着的时候往右划也收得起来
    }
    required init?(coder: NSCoder) { fatalError() }
    /// 右上角：随信的歌
    func song(on: Bool) {
        guard !s.title.isEmpty else { return }
        let a = NSMutableAttributedString(
            string: on ? "♪  " : "▷  ",
            attributes: [
                .font: UIFont.systemFont(ofSize: 10),
                .foregroundColor: s.night
                    ? UIColor(red: 0.86, green: 0.74, blue: 0.53, alpha: 1) : UIColor(red: 0.72, green: 0.57, blue: 0.33, alpha: 1),
            ])
        a.append(
            NSAttributedString(
                string: s.title, attributes: [.font: letterFont(11.5), .foregroundColor: UIColor(white: s.night ? 1 : 0.15, alpha: 0.55)]))
        tune.setAttributedTitle(a, for: .normal)
        tune.titleLabel?.lineBreakMode = .byTruncatingTail
        tune.contentHorizontalAlignment = .trailing
    }

    // MARK: 一屏一屏的图：眼前和上下各一屏，远的放掉

    private func put(_ k: Int, _ im: UIImage) {
        let v = UIImageView(image: im)
        v.frame = CGRect(x: 0, y: CGFloat(k) * s.size.height, width: im.size.width, height: im.size.height)
        v.layer.isOpaque = true
        scroll.insertSubview(v, at: 0)
        tiles[k] = v
        asked.insert(k)
    }
    private func feed() {
        let c = scroll.contentOffset.y / s.size.height
        let lo = max(0, Int(floor(c)) - 1)
        let hi = min(s.pages - 1, Int(floor(c)) + 2)
        for (k, v) in tiles where k < lo - 1 || k > hi + 1 {
            v.removeFromSuperview()
            tiles[k] = nil
            asked.remove(k)
        }
        guard lo <= hi else { return }
        for k in lo...hi where !asked.contains(k) {
            asked.insert(k)
            let sheet = s
            Task {
                let im = await Task.detached(priority: .userInitiated) { sheet.draw(k) }.value
                let im2 = await im.byPreparingForDisplay() ?? im
                if asked.contains(k), tiles[k] == nil { put(k, im2) }
            }
        }
    }
    func scrollViewDidScroll(_ _: UIScrollView) { if !busy { feed() } }

    // MARK: 摊开：从半开着的样子，三折一起打开

    func unfold(from r: CGRect) {
        guard let im = tiles[0]?.image?.cgImage else { return }
        busy = true
        page.isHidden = true
        let box = CALayer()
        let W = bounds.width
        let H = bounds.height / 3
        let dur = 0.62
        let tm = CAMediaTimingFunction(controlPoints: 0.22, 0.9, 0.24, 1)
        let t0 = CACurrentMediaTime()
        box.frame = bounds
        var t3 = CATransform3DIdentity
        t3.m34 = -1 / 1300
        box.sublayerTransform = t3
        layer.addSublayer(box)
        func anim(_ l: CALayer, _ k: String, _ a: Any, _ b: Any, _ d: Double, _ f: CAMediaTimingFunction) {
            let x = CABasicAnimation(keyPath: k)
            x.fromValue = a
            x.toValue = b
            x.duration = d
            x.beginTime = t0
            x.fillMode = .both
            x.isRemovedOnCompletion = false
            x.timingFunction = f
            l.add(x, forKey: k)
        }
        CATransaction.begin()
        CATransaction.setCompletionBlock { [weak self] in
            guard let p = self else { return }
            p.page.isHidden = false
            box.removeFromSuperlayer()
            p.busy = false
            p.feed()
            p.tune.alpha = 0
            UIView.animate(withDuration: 0.35, delay: 0, options: [.allowUserInteraction]) { p.tune.alpha = 1 }
        }
        for (k, ay, a) in [(1, CGFloat(0), CGFloat(0)), (0, 1, -1.18), (2, 0, 1.18)] {
            let l = CALayer()
            let sh = CAGradientLayer()
            l.contents = im
            l.contentsRect = CGRect(x: 0, y: CGFloat(k) / 3, width: 1, height: 1 / 3)
            l.isOpaque = true
            l.anchorPoint = CGPoint(x: 0.5, y: ay)
            l.bounds = CGRect(x: 0, y: 0, width: W, height: H + (k == 1 ? 0.5 : 0))
            l.position = CGPoint(x: W / 2, y: k == 2 ? 2 * H : H)
            l.allowsEdgeAntialiasing = true
            let c = (s.night ? UIColor.white : UIColor(red: 0.2, green: 0.24, blue: 0.32, alpha: 1))
            sh.frame = l.bounds
            sh.colors =
                k == 0
                ? [c.withAlphaComponent(0.02).cgColor, c.withAlphaComponent(0.16).cgColor]
                : [c.withAlphaComponent(0.16).cgColor, c.withAlphaComponent(0.02).cgColor]
            sh.opacity = 0
            l.addSublayer(sh)
            box.addSublayer(l)
            if k != 1 {
                anim(l, "transform.rotation.x", a, 0, dur, tm)
                anim(sh, "opacity", 1, 0, dur, tm)
            }
        }
        let z = r.width / W
        let from = CATransform3DScale(CATransform3DMakeTranslation(0, r.midY - bounds.midY, 0), z, z, 1)
        anim(box, "transform", NSValue(caTransform3D: from), NSValue(caTransform3D: CATransform3DIdentity), dur, tm)
        anim(box, "opacity", 0, 1, 0.14, CAMediaTimingFunction(name: .easeOut))
        CATransaction.commit()
    }
    /// 当成一张摆着的纸用（宽屏）：有影子，不往右划
    private var still = false
    func card(night n: Bool) {
        still = true
        layer.shadowColor = UIColor(red: 0.2, green: 0.24, blue: 0.36, alpha: 1).cgColor
        layer.shadowOpacity = n ? 0 : 0.22
        layer.shadowRadius = 26
        layer.shadowOffset = CGSize(width: 0, height: 16)
        layer.shadowPath = CGPath(rect: bounds, transform: nil)
        if n {
            page.layer.borderColor = UIColor(white: 1, alpha: 0.16).cgColor
            page.layer.borderWidth = 0.75
        }
    }
    /// 改高矮（宽的要重排，见 take）
    func fit(_ h: CGFloat) {
        guard abs(h - bounds.height) > 0.5 else { return }
        bounds.size.height = h
        page.frame = CGRect(x: 0, y: 0, width: bounds.width, height: h)
        scroll.frame = page.bounds
        if still { layer.shadowPath = CGPath(rect: bounds, transform: nil) }
        if !busy { feed() }
    }
    /// 接着旧的那张读：滚到同一处，眼前的字画好了旧的再淡掉
    func take(_ old: LetterPaperView) {
        let a = old.scroll.contentSize.height - old.scroll.bounds.height
        let k = a > 1 ? max(0, min(1, old.scroll.contentOffset.y / a)) : 0
        scroll.contentOffset.y = k * max(0, scroll.contentSize.height - scroll.bounds.height)
        feed()
        old.isUserInteractionEnabled = false
        Task {
            for _ in 0..<40 {
                let c = Int(scroll.contentOffset.y / s.size.height)
                if tiles[c] != nil, c + 1 >= s.pages || tiles[c + 1] != nil { break }
                try? await Task.sleep(nanoseconds: 20_000_000)
            }
            UIView.animate(withDuration: 0.22) {
                old.alpha = 0
            } completion: { _ in
                old.removeFromSuperview()
            }
        }
    }
    func close() {
        guard !still, !busy, isUserInteractionEnabled else { return }
        slide()
    }
    private func slide() {
        onClose?()
        isUserInteractionEnabled = false
        UIView.animate(withDuration: 0.28, delay: 0, options: [.curveEaseOut]) {
            self.page.transform = CGAffineTransform(translationX: self.bounds.width + 30, y: 0)
        } completion: { _ in
            self.removeFromSuperview()
        }
    }
    func key(_ k: String) {
        let h = scroll.bounds.height * (k == "space" ? 0.86 : 0.25)
        let d: CGFloat = k == "up" ? -h : k == "down" || k == "space" ? h : 0
        guard d != 0 else { return }
        let y = max(0, min(scroll.contentSize.height - scroll.bounds.height, scroll.contentOffset.y + d))
        scroll.setContentOffset(CGPoint(x: 0, y: y), animated: true)
    }
    override func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        guard !still, let p = g as? UIPanGestureRecognizer, !busy else { return false }
        let v = p.velocity(in: self)
        return v.x > 0 && v.x > abs(v.y) * 1.3
    }
    @objc private func pan(_ g: UIPanGestureRecognizer) {
        let x = max(0, g.translation(in: self).x)
        let v = g.velocity(in: self).x
        switch g.state {
        case .began:
            page.layer.shadowOpacity = 0.14
            page.layer.shadowRadius = 18
            page.layer.shadowPath = UIBezierPath(rect: page.bounds).cgPath
        case .changed: page.transform = CGAffineTransform(translationX: x, y: 0)
        case .ended, .cancelled:
            if x > bounds.width * 0.26 || v > 600 {
                slide()
            } else {
                UIView.animate(withDuration: 0.32, delay: 0, usingSpringWithDamping: 0.9, initialSpringVelocity: 0) {
                    self.page.transform = .identity
                } completion: { _ in
                    self.page.layer.shadowOpacity = 0
                }
            }
        default: break
        }
    }
}
