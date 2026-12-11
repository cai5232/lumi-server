import UIKit

// 宽屏读信：左边一扇拱窗，窗外是明信片那张画（寄信人那天站的地方），窗台上靠着那张明信片的背面，右边是信纸，纸里自己滚。
// 后面就是虚掉的那间屋子，光照旧跟着钟点走。窗从手里那张明信片长出来，收的时候缩回去。

@MainActor
final class WindowReadingView: UIView {
    private(set) var paper: LetterPaperView
    var onBlank: (() -> Void)?
    private(set) var leaving = false
    private(set) var field: CGRect
    let night: Bool
    private let solo: Bool, pane = CALayer(), hole = CAShapeLayer(), frameL = CAShapeLayer(), line = CAShapeLayer(), bar = CALayer(),
        sill = CALayer(), glass = CALayer(), card = UIImageView(), word = UILabel(), hold = UIView()
    private var win = CGRect.zero
    var home = CGRect.zero

    /// 信纸多大：照窗口高，不跟着无限变宽
    static func paper(_ f: CGRect) -> CGSize { CGSize(width: min(520, max(380, (f.width * 0.40).rounded())), height: max(360, f.height - 2 * 36)) }
    private static func arch(_ r: CGRect) -> CGPath {
        let p = CGMutablePath()
        let R = r.width / 2
        p.move(to: CGPoint(x: r.minX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + R))
        p.addArc(center: CGPoint(x: r.midX, y: r.minY + R), radius: R, startAngle: .pi, endAngle: 0, clockwise: false)
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.closeSubpath()
        return p
    }

    init(field f: CGRect, sheet: TypesetLetter, first: UIImage, art: UIImage?, back: UIImage?, time: String, night n: Bool) {
        field = f
        night = n
        solo = art == nil
        paper = LetterPaperView(sheet, first: first)
        super.init(frame: .zero)
        addSubview(hold)
        hold.isUserInteractionEnabled = false
        let white = n ? UIColor(white: 0.10, alpha: 1) : UIColor(white: 0.995, alpha: 1)
        do {
            // 窗框：一圈白木头，里口一道细金；横档在起拱的地方；窗台探出来一截
            frameL.fillColor = white.cgColor
            frameL.shadowColor = UIColor(red: 0.2, green: 0.24, blue: 0.36, alpha: 1).cgColor
            frameL.shadowOpacity = n ? 0 : 0.20
            frameL.shadowRadius = 22
            frameL.shadowOffset = CGSize(width: 0, height: 14)
            if n {
                frameL.strokeColor = UIColor(white: 1, alpha: 0.16).cgColor
                frameL.lineWidth = 0.75
            }
            pane.contents = art?.cgImage
            pane.contentsGravity = .resizeAspectFill
            pane.contentsRect = CGRect(x: 0.035, y: 0.035, width: 0.93, height: 0.93)  // 有的画自带一圈纸边，裁掉
            pane.mask = hole
            line.fillColor = nil
            line.strokeColor = UIColor(red: 0.80, green: 0.66, blue: 0.42, alpha: n ? 0.5 : 0.75).cgColor
            line.lineWidth = 1
            bar.backgroundColor = white.cgColor
            bar.shadowOpacity = n ? 0 : 0.18
            bar.shadowRadius = 3
            bar.shadowOffset = CGSize(width: 0, height: 3)
            sill.backgroundColor = white.cgColor
            sill.cornerRadius = 3
            sill.shadowOpacity = n ? 0 : 0.22
            sill.shadowRadius = 12
            sill.shadowOffset = CGSize(width: 0, height: 10)
            sill.shadowColor = frameL.shadowColor
            if n {
                sill.borderColor = UIColor(white: 1, alpha: 0.16).cgColor
                sill.borderWidth = 0.75
            }
            for l in [frameL, pane, line, bar, sill] as [CALayer] { hold.layer.addSublayer(l) }
            card.image = back
            card.transform = CGAffineTransform(rotationAngle: -0.055)
            card.layer.shadowOpacity = n ? 0 : 0.24
            card.layer.shadowRadius = 10
            card.layer.shadowOffset = CGSize(width: 2, height: 8)
            card.layer.allowsEdgeAntialiasing = true
            hold.addSubview(card)
            word.text = time.isEmpty ? "" : RackText.current.outside(time)
            word.font = letterFont(12)
            word.textColor = UIColor(white: n ? 1 : 0.15, alpha: 0.55)
            word.textAlignment = .center
            hold.addSubview(word)
        }
        paper.card(night: n)
        addSubview(paper)
        place(f)
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(blank(_:))))
    }
    required init?(coder: NSCoder) { fatalError() }
    /// 摆一遍：窗口改了大小、侧栏收放也走这儿。窄得摆不下窗就只留信纸
    func place(_ f: CGRect) {
        field = f
        let pz = CGSize(width: paper.bounds.width, height: Self.paper(f).height)
        let gap: CGFloat = 64
        let ww = min(f.width - pz.width - gap - 2 * 44, (f.height - 150) * 0.72, 560)
        let one = ww < 220 || solo
        let w0 = one ? 0 : ww
        let x0 = f.midX - ((one ? 0 : w0 + gap) + pz.width) / 2
        let wh = min(w0 * 1.36, f.height - 150)
        win = one ? .zero : CGRect(x: x0, y: (f.height - wh) / 2 - 18, width: w0, height: wh)
        hold.isHidden = one
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        paper.fit(pz.height)
        paper.center = CGPoint(x: one ? f.midX : win.maxX + gap + pz.width / 2, y: f.height / 2)
        guard !one else { return }
        let o = win.insetBy(dx: -15, dy: -15)
        for l in [pane, hole, frameL, line, bar, sill] as [CALayer] { l.removeAllAnimations() }
        frameL.path = Self.arch(CGRect(x: o.minX, y: o.minY, width: o.width, height: o.height - 4))
        frameL.shadowPath = frameL.path
        pane.frame = win
        hole.path = Self.arch(CGRect(origin: .zero, size: win.size))
        line.path = Self.arch(win)
        bar.frame = CGRect(x: win.minX, y: win.minY + win.width / 2 - 4, width: win.width, height: 8)
        bar.shadowPath = CGPath(rect: bar.bounds, transform: nil)
        sill.frame = CGRect(x: win.minX - 34, y: win.maxY + 8, width: win.width + 68, height: 15)
        sill.shadowPath = CGPath(rect: sill.bounds, transform: nil)
        let cw = min(236, win.width * 0.52)
        let ch = cw * 2 / 3
        card.bounds = CGRect(x: 0, y: 0, width: cw, height: ch)
        card.center = CGPoint(x: win.minX + cw * 0.40, y: win.maxY + 8 - ch * 0.47)
        card.layer.shadowPath = CGPath(rect: card.bounds, transform: nil)
        word.frame = CGRect(x: win.minX - 40, y: sill.frame.maxY + 14, width: win.width + 80, height: 18)
    }
    /// 信纸换成新排的那份（宽窄变了），读到哪儿还在哪儿
    func swap(_ p: LetterPaperView) {
        let old = paper
        p.card(night: night)
        insertSubview(p, belowSubview: old)
        paper = p
        place(field)
        p.take(old)
    }
    @objc private func blank(_ g: UITapGestureRecognizer) {
        let p = g.location(in: self)
        if !paper.frame.insetBy(dx: -20, dy: -20).contains(p), !(win.width > 0 && win.insetBy(dx: -30, dy: -30).contains(p)) { onBlank?() }
    }
    /// 窗从那张明信片长出来
    func enter(from r: CGRect, _ done: @escaping () -> Void) {
        home = r
        paper.unfold(from: CGRect(x: paper.frame.width * 0.2, y: paper.frame.height / 2 - 60, width: paper.frame.width * 0.6, height: 120))
        guard win.width > 0 else {
            done()
            return
        }
        for l in [frameL, line, bar, sill] as [CALayer] { l.opacity = 0 }
        card.alpha = 0
        word.alpha = 0
        let c1 = card.center
        card.center.y += 26
        move(open: true) { done() }
        UIView.animate(withDuration: 0.5, delay: 0.40, usingSpringWithDamping: 0.82, initialSpringVelocity: 0) {
            self.card.alpha = 1
            self.card.center = c1
        }
        UIView.animate(withDuration: 0.4, delay: 0.5) { self.word.alpha = 1 }
    }
    private func move(open: Bool, _ done: @escaping () -> Void) {
        let d = open ? 0.56 : 0.40
        let tm = CAMediaTimingFunction(controlPoints: 0.25, 0.9, 0.25, 1)
        let z = CGRect(origin: .zero, size: win.size)
        let h = home
        func flat(_ s: CGSize) -> CGPath {
            let p = CGMutablePath()
            let R = min(s.width / 2, 1)
            p.move(to: CGPoint(x: 0, y: s.height))
            p.addLine(to: CGPoint(x: 0, y: R))
            p.addArc(
                center: CGPoint(x: s.width / 2, y: R), radius: s.width / 2, startAngle: .pi, endAngle: 0, clockwise: false,
                transform: .identity.translatedBy(x: 0, y: 0).scaledBy(x: 1, y: 0.004))
            p.addLine(to: CGPoint(x: s.width, y: s.height))
            p.closeSubpath()
            return p
        }
        func run(_ l: CALayer, _ k: String, _ a: Any, _ b: Any, _ t: Double = 0, _ dd: Double? = nil) {
            let x = CABasicAnimation(keyPath: k)
            x.fromValue = a
            x.toValue = b
            x.duration = dd ?? d
            x.beginTime = CACurrentMediaTime() + t
            x.timingFunction = tm
            x.fillMode = .both
            x.isRemovedOnCompletion = false
            l.add(x, forKey: k)
        }
        CATransaction.begin()
        CATransaction.setCompletionBlock { [weak self] in
            guard let s = self else { return }
            if open {
                CATransaction.begin()
                CATransaction.setDisableActions(true)
                for l in [s.pane, s.hole, s.frameL, s.line, s.bar, s.sill] as [CALayer] {
                    l.opacity = 1
                    l.removeAllAnimations()
                }
                CATransaction.commit()
            }
            done()
        }
        let b0 = NSValue(cgRect: CGRect(origin: .zero, size: h.size))
        let b1 = NSValue(cgRect: z)
        let p0 = NSValue(cgPoint: CGPoint(x: h.midX, y: h.midY))
        let p1 = NSValue(cgPoint: CGPoint(x: win.midX, y: win.midY))
        let m0 = flat(h.size)
        let m1 = Self.arch(z)
        run(pane, "bounds", open ? b0 : b1, open ? b1 : b0)
        run(pane, "position", open ? p0 : p1, open ? p1 : p0)
        run(hole, "path", open ? m0 : m1, open ? m1 : m0)
        for l in [frameL, line, bar, sill] as [CALayer] { run(l, "opacity", open ? 0 : 1, open ? 1 : 0, open ? 0.30 : 0, open ? 0.34 : 0.14) }
        CATransaction.commit()
    }
    func leave(_ done: @escaping () -> Void) {
        guard !leaving else { return }
        leaving = true
        isUserInteractionEnabled = false
        UIView.animate(withDuration: 0.30, delay: 0, options: [.curveEaseIn]) {
            self.paper.transform = CGAffineTransform(translationX: 60, y: 0)
            self.paper.alpha = 0
            self.card.alpha = 0
            self.word.alpha = 0
        }
        if win.width > 0 { move(open: false, done) } else { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { done() } }
    }
}
