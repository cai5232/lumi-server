import CoreText
import SceneKit

// 架子前头台面上的三样：信插里没拆的信、折着的足迹地图、「一封在路上」的小瓷牌。都不跟着架子转。

extension RackArt {
    /// 信纸顶上那枚邮戳（透明底）
    static func postmark(_ e: Envelope, night: Bool) -> CGImage {
        let c = ctx(660, 420)
        c.translateBy(x: 210, y: 205)
        c.rotate(by: 0.12)
        markIn(c, .zero, 170, ring: e.ring, mid: e.mid, night ? g(1, 0.9) : hex("#a8322a"), dark: false, faded: false)
        return c.makeImage()!
    }
    static func foot() -> CGImage {
        let S = 256
        let c = ctx(S, S)
        let k = { (a: CGFloat) in CGColor(srgbRed: 0.13, green: 0.15, blue: 0.19, alpha: a) }
        c.drawRadialGradient(
            CGGradient(colorsSpace: rgb, colors: [k(0.42), k(0.26), k(0.07), k(0)] as CFArray, locations: [0, 0.4, 0.75, 1])!,
            startCenter: CGPoint(x: 128, y: 128), startRadius: 0, endCenter: CGPoint(x: 128, y: 128), endRadius: 126, options: [])
        return c.makeImage()!
    }
    static func hex(_ s: String, _ a: CGFloat = 1) -> CGColor {
        let v = UInt32(s.replacingOccurrences(of: "#", with: ""), radix: 16) ?? 0
        return CGColor(srgbRed: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: a)
    }
    static func width(_ s: String, _ f: CTFont, kern: CGFloat = 0) -> CGFloat {
        CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(attr(s, f, ink, kern: kern)), nil, nil, nil))
    }
    /// 信封上字的颜色、邮戳的颜色
    static let envInk: [String: String] = [
        "east": "#3a2a14", "song": "#2c3a30", "wa": "#262a33", "dunhuang": "#3b2414", "papyrus": "#3a2a14", "greek": "#1f130c", "west": "#2d2216",
        "venice": "#2b2320", "persia": "#ecd393", "north": "#243038", "victorian": "#2a2420", "modern": "#2d2216", "myth": "#ecdcae",
        "celtic": "#efe5c4", "kraft": "#2a1c0e", "ink": "#1f1f1f", "sakura": "#4a2c33", "lacquer": "#e3c37a", "chart": "#2e2414", "illum": "#2d2216",
        "byzantine": "#2a1608", "nouveau": "#3a2e1e", "deco": "#e2c47c", "frost": "#22384a", "starmap": "#e6d6a8", "herbarium": "#33301f",
    ]
    static func darkEnv(_ e: Envelope) -> Bool { e.dark || ["persia", "myth", "celtic", "lacquer", "deco", "starmap"].contains(e.paper) }
    static func markInk(_ e: Envelope) -> CGColor {
        darkEnv(e) ? hex("#dcc27a") : ["east", "song", "wa", "dunhuang", "ink", "sakura"].contains(e.paper) ? hex("#a8322a") : hex("#2b2015")
    }

    /// 齿孔邮票
    static func stampIn(_ c: CGContext, _ o: CGRect, _ u: URL?, k: CGFloat = 1) {
        c.saveGState()
        c.setShadow(offset: CGSize(width: 0, height: -2 * k), blur: 5 * k, color: CGColor(srgbRed: 0.1, green: 0.08, blue: 0.05, alpha: 0.3))
        c.beginTransparencyLayer(auxiliaryInfo: nil)
        c.setFillColor(hex("#fbf9f4"))
        c.fill(o)
        c.setBlendMode(.clear)
        let nx = 10
        let ny = 13
        let rr = o.width / 10 * 0.27
        for a in 0...nx {
            for y in [o.minY, o.maxY] {
                c.fillEllipse(in: CGRect(x: o.minX + o.width * CGFloat(a) / CGFloat(nx) - rr, y: y - rr, width: rr * 2, height: rr * 2))
            }
        }
        for a in 0...ny {
            for x in [o.minX, o.maxX] {
                c.fillEllipse(in: CGRect(x: x - rr, y: o.minY + o.height * CGFloat(a) / CGFloat(ny) - rr, width: rr * 2, height: rr * 2))
            }
        }
        c.endTransparencyLayer()
        c.restoreGState()
        let q = o.insetBy(dx: o.width * 0.07, dy: o.width * 0.07)
        if let u, let im = load(u, max: 600) {
            c.saveGState()
            c.clip(to: q)
            let s = max(q.width / CGFloat(im.width), q.height / CGFloat(im.height))
            let w = CGFloat(im.width) * s
            let h = CGFloat(im.height) * s
            c.draw(im, in: CGRect(x: q.midX - w / 2, y: q.midY - h / 2, width: w, height: h))
            c.restoreGState()
        } else {
            c.setFillColor(hex("#c9b48a"))
            c.fill(q)
        }
    }
    /// 邮戳：两圈、外圈字、当中年月，右边四道水波。faded：没拆的只留一点痕迹
    static func markIn(
        _ c: CGContext, _ o: CGPoint, _ R: CGFloat, ring: String, mid: String, _ col: CGColor, dark: Bool, faded: Bool, waves: Bool = true
    ) {
        c.saveGState()
        c.setBlendMode(dark ? .screen : .multiply)
        c.setAlpha(faded ? 0.42 : 0.82)
        c.beginTransparencyLayer(auxiliaryInfo: nil)
        c.setStrokeColor(col)
        c.setLineWidth(R * 0.034)
        c.strokeEllipse(in: CGRect(x: o.x - R, y: o.y - R, width: 2 * R, height: 2 * R))
        c.setLineWidth(R * 0.02)
        c.strokeEllipse(in: CGRect(x: o.x - R * 0.68, y: o.y - R * 0.68, width: R * 1.36, height: R * 1.36))
        arc(c, ring, song(R * 0.215), col, center: o, r: R * 0.75, kern: R * 0.05, maxSweep: 5.2, mid: 1.9)
        var z = R * 0.26
        while z > R * 0.1, width(mid, song(z)) > R * 1.12 { z *= 0.94 }
        line(c, mid, song(z), col, x: o.x, y: o.y - z * 0.36, align: 0.5)
        if waves {
            c.setLineWidth(R * 0.032)
            for k in 0..<4 {
                let y = o.y + R * (0.42 - 0.28 * CGFloat(k))
                c.move(to: CGPoint(x: o.x + R * 0.94, y: y))
                for i in 1...24 {
                    let x = CGFloat(i) / 24
                    c.addLine(to: CGPoint(x: o.x + R * (0.94 + 1.15 * x), y: y + sin(x * 22) * R * 0.045))
                }
                c.strokePath()
            }
        }
        c.endTransparencyLayer()
        if faded { c.setBlendMode(.normal) }
        c.restoreGState()
    }
    /// 信封正面：纸、落款、收信人、邮票、邮戳
    static func envelope(_ e: Envelope, paper: URL?, stamp: URL?, opened: Bool, w: Int) -> CGImage {
        let W: CGFloat = 1280
        let H: CGFloat = 800
        let k = CGFloat(w) / W
        let c = ctx(w, Int((H * k).rounded()))
        c.scaleBy(x: k, y: k)
        c.interpolationQuality = .high
        func Y(_ t: CGFloat) -> CGFloat { H - t }  // t 从上往下量
        paperIn(c, e, paper, CGRect(x: 0, y: 0, width: W, height: H))
        let col = e.paper == "custom" ? (e.dark ? hex("#ecdcae") : hex("#2d2216")) : hex(envInk[e.paper] ?? "#2d2216")
        let dim = col.copy(alpha: 0.6)!
        if e.vertical {
            let r = CGRect(x: W / 2 - W * 0.085, y: H * 0.14, width: W * 0.17, height: H * 0.72)
            c.setStrokeColor(["east", "dunhuang"].contains(e.paper) ? hex("#b23a2a") : col.copy(alpha: 0.5)!)
            c.setLineWidth(3)
            c.stroke(r)
            c.setLineWidth(1.2)
            c.stroke(r.insetBy(dx: -9, dy: -9))
            let t = Array(e.to)
            let z: CGFloat = 92
            let st: CGFloat = 112
            let tot = CGFloat(t.count) * st
            for (i, ch) in t.enumerated() where ch != " " {
                line(c, String(ch), song(z), col, x: W / 2, y: H / 2 + tot / 2 - CGFloat(i) * st - z, align: 0.5)
            }
            let f = Array(e.from)
            let fx = ["song", "sakura"].contains(e.paper) ? W * 0.89 : W * 0.10
            for (i, ch) in f.enumerated() where ch != " " {
                line(c, String(ch), song(38), dim, x: fx, y: H * 0.12 + CGFloat(f.count - 1 - i) * 46, align: 0.5)
            }
        } else {
            let x0 = ["venice": 0.32, "illum": 0.27, "herbarium": 0.25][e.paper] ?? 0.12
            let x = W * x0
            let to = e.to
            line(c, e.from, song(34), dim, x: x, y: Y(H * 0.13 + 32), kern: 8)
            var z: CGFloat = 104
            while z > 60, width(to, song(z)) > W * 0.50 { z -= 3 }
            line(c, to, song(z), col, x: x, y: Y(H * 0.40 + 104), kern: 4)
            c.setStrokeColor(col.copy(alpha: 0.24)!)
            c.setLineWidth(2.4)
            for t in [0.64, 0.765] as [CGFloat] {
                c.move(to: CGPoint(x: x, y: Y(H * t)))
                c.addLine(to: CGPoint(x: W * 0.70, y: Y(H * t)))
                c.strokePath()
            }
            if e.paper == "modern" {
                let r = CGRect(x: W * 0.12, y: Y(H * 0.335), width: 190, height: 50)
                c.setStrokeColor(hex("#2f4d7a"))
                c.setLineWidth(2.5)
                c.stroke(r)
                line(c, "PAR AVION", song(26), hex("#2f4d7a"), x: r.midX, y: r.minY + 16, align: 0.5, kern: 3)
            }
        }
        let sw = W * 0.165
        let sr = CGRect(x: W * 0.93 - sw, y: Y(H * 0.11) - sw / 0.78, width: sw, height: sw / 0.78)
        stampIn(c, sr, stamp)
        c.saveGState()
        let o = CGPoint(x: sr.minX - 58, y: sr.midY - 10)
        c.translateBy(x: o.x, y: o.y)
        c.rotate(by: 0.19)
        markIn(c, .zero, 108, ring: e.ring, mid: e.mid, markInk(e), dark: darkEnv(e), faded: !opened)
        c.restoreGState()
        // 纸边一圈亮、往里一点暗
        c.setStrokeColor(g(1, 0.35))
        c.setLineWidth(5)
        c.stroke(CGRect(x: 2, y: 2, width: W - 4, height: H - 4))
        return c.makeImage()!
    }
    static let envBase: [String: String] = [
        "east": "#efe5cf", "song": "#e3e9e8", "wa": "#f4eee2", "dunhuang": "#d9ae7c", "papyrus": "#dcc08a", "greek": "#c9673a", "west": "#e8d6ae",
        "venice": "#f2e9d6", "persia": "#1b3765", "north": "#c9d1d3", "victorian": "#f5f0e6", "modern": "#e6d8bd", "myth": "#1d2336",
        "celtic": "#2b4433", "kraft": "#b98c5a", "ink": "#f3f1ea", "sakura": "#f6eceb", "lacquer": "#141010", "chart": "#e2cfa3", "illum": "#efe1bf",
        "byzantine": "#c99a3e", "nouveau": "#f1e6cf", "deco": "#141414", "frost": "#e6eef3", "starmap": "#16203a", "herbarium": "#f2ecdc",
    ]
    static func envColor(_ e: Envelope) -> CGColor { e.paper == "custom" ? hex(e.dark ? "#1d1a18" : "#e8dcc4") : hex(envBase[e.paper] ?? "#e8dcc4") }
    static func paperIn(_ c: CGContext, _ e: Envelope, _ u: URL?, _ r: CGRect) {
        c.setFillColor(envColor(e))
        c.fill(r)
        if let u, let im = load(u, max: 1400) {
            c.saveGState()
            c.clip(to: r)
            let s = max(r.width / CGFloat(im.width), r.height / CGFloat(im.height))
            let w = CGFloat(im.width) * s
            let h = CGFloat(im.height) * s
            c.draw(im, in: CGRect(x: r.midX - w / 2, y: r.midY - h / 2, width: w, height: h))
            c.restoreGState()
        }
    }

    /// 手绘的陆地线：land.json 里的 a（M x y L x y …）
    static func landPath(_ u: URL, _ key: String = "a") -> CGPath {
        let p = CGMutablePath()
        guard let d = try? Data(contentsOf: u), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let s = o[key] as? String else {
            return p
        }
        var op: UInt8 = 77
        var num: [CGFloat] = []
        var cur: [UInt8] = []
        func flush() {
            if !cur.isEmpty {
                num.append(CGFloat(Double(String(decoding: cur, as: UTF8.self)) ?? 0))
                cur = []
            }
            if num.count == 2 {
                let q = CGPoint(x: num[0], y: num[1])
                if op == 77 {
                    p.move(to: q)
                    op = 76
                } else {
                    p.addLine(to: q)
                }
                num = []
            }
        }
        for b in s.utf8 {
            switch b {
            case 77, 76:
                flush()
                op = b
            case 90:
                flush()
                p.closeSubpath()
            case 32, 44: flush()
            case 45 where !cur.isEmpty:
                flush()
                cur = [45]
            default: cur.append(b)
            }
        }
        flush()
        return p
    }
    /// 折起来的足迹地图：三折，纸上印着陆地线和走过的那条路
    static func leaflet(land: CGPath, foot: [Footprint], w: Int) -> CGImage {
        let W: CGFloat = 1260
        let H: CGFloat = 840
        let k = CGFloat(w) / W
        let c = ctx(w, Int(H * k))
        c.scaleBy(x: k, y: k)
        c.setFillColor(hex("#fdfcf9"))
        c.fill(CGRect(x: 0, y: 0, width: W, height: H))
        c.saveGState()
        c.clip(to: CGRect(x: 36, y: 36, width: W - 72, height: H - 72))
        c.translateBy(x: W * 0.46, y: H * 0.5)
        let s: CGFloat = 1.5
        c.scaleBy(x: s, y: -s)
        c.translateBy(x: -120, y: 480)
        c.setFillColor(hex("#eaf5f6"))
        c.fill(CGRect(x: -1400, y: -900, width: 2800, height: 1600))
        c.setStrokeColor(hex("#456e7a", 0.10))
        c.setLineWidth(0.6)
        for x in stride(from: CGFloat(-1272.8), through: 1300, by: 106.066) {
            c.move(to: CGPoint(x: x, y: -900))
            c.addLine(to: CGPoint(x: x, y: 600))
        }
        for y in stride(from: CGFloat(-900), through: 600, by: 150) {
            c.move(to: CGPoint(x: -1400, y: y))
            c.addLine(to: CGPoint(x: 1400, y: y))
        }
        c.strokePath()
        c.setLineJoin(.round)
        for (w, u) in [(CGFloat(19), "#dcf0f2"), (10, "#c9e6e9")] {
            c.addPath(land)
            c.setStrokeColor(hex(u))
            c.setLineWidth(w)
            c.strokePath()
        }
        c.addPath(land)
        c.setFillColor(hex("#fffffd"))
        c.fillPath()
        c.addPath(land)
        c.setStrokeColor(hex("#456e7a"))
        c.setLineWidth(1.2)
        c.strokePath()
        let ps = foot.compactMap { f -> CGPoint? in
            guard let q = f.geo, q.count == 2, true else { return nil }
            return CGPoint(x: q[1] * 7.0710678, y: -q[0] * 10)
        }
        c.setStrokeColor(hex("#b08747", 0.8))
        c.setLineWidth(1.5)
        for i in ps.indices.dropFirst() {
            let a = ps[i - 1]
            let b = ps[i]
            let dx = b.x - a.x
            let dy = b.y - a.y
            let d = max(hypot(dx, dy), 0.001)
            var nx = -dy / d
            var ny = dx / d
            if ny > 0 {
                nx = -nx
                ny = -ny
            }
            let w = min(d * 0.16, 160)
            c.move(to: a)
            c.addQuadCurve(to: b, control: CGPoint(x: (a.x + b.x) / 2 + nx * w, y: (a.y + b.y) / 2 + ny * w))
        }
        c.strokePath()
        for q in ps {
            c.setFillColor(hex("#b08747"))
            c.fillEllipse(in: CGRect(x: q.x - 4, y: q.y - 4, width: 8, height: 8))
            c.setFillColor(hex("#ffffff"))
            c.fillEllipse(in: CGRect(x: q.x - 2.4, y: q.y - 2.4, width: 4.8, height: 4.8))
        }
        c.restoreGState()
        c.setStrokeColor(gold)
        c.setLineWidth(3)
        c.stroke(CGRect(x: 30, y: 30, width: W - 60, height: H - 60))
        return c.makeImage()!
    }
    /// 小瓷牌：两行字
    static func plate(_ a: String, _ b: String?, w: CGFloat, h: CGFloat) -> CGImage {
        let W = Int(w * 620)
        let H = Int(h * 620)
        let c = ctx(W, H)
        let r = CGRect(x: 4, y: 4, width: W - 8, height: H - 8)
        let q = CGFloat(H) * 0.20
        c.addPath(CGPath(roundedRect: r, cornerWidth: q, cornerHeight: q, transform: nil))
        c.setFillColor(g(0.995))
        c.fillPath()
        c.addPath(CGPath(roundedRect: r.insetBy(dx: 8, dy: 8), cornerWidth: q * 0.8, cornerHeight: q * 0.8, transform: nil))
        c.setStrokeColor(gold)
        c.setLineWidth(4.5)
        c.strokePath()
        let X = CGFloat(W) / 2
        if let b {
            var z = CGFloat(H) * 0.29
            while width(a, song(z)) > CGFloat(W) * 0.84 { z *= 0.95 }
            line(c, a, song(z), ink, x: X, y: CGFloat(H) * 0.54, align: 0.5)
            var y = CGFloat(H) * 0.235
            while width(b, song(y)) > CGFloat(W) * 0.84 { y *= 0.95 }
            line(c, b, song(y), soft, x: X, y: CGFloat(H) * 0.20, align: 0.5)
        } else {
            var z = CGFloat(H) * 0.46
            while width(a, song(z)) > CGFloat(W) * 0.82 { z *= 0.95 }
            line(c, a, song(z), ink, x: X, y: CGFloat(H) / 2 - z * 0.36, align: 0.5)
        }
        return c.makeImage()!
    }
}

final class RackProps {
    let node = SCNNode(), mail = SCNNode(), map = SCNNode(), sign = SCNNode()
    private(set) var envs: [SCNNode] = []
    static let ew: CGFloat = 1.34, eh: CGFloat = 0.8375
    private let gold: SCNMaterial, mat: () -> SCNMaterial, dir: URL
    private let tag = SCNNode(), plateN = SCNNode()
    private var signText = ""

    /// 竖屏都摆在架子跟前；横窗口往两边放开
    func spread(_ wide: Bool) {
        mail.position = wide ? SCNVector3(-3.55, 0, 2.15) : SCNVector3(-1.10, 0, 3.05)
        mail.eulerAngles.y = wide ? 0.30 : 0.20
        map.position = wide ? SCNVector3(3.60, 0, 2.05) : SCNVector3(1.42, 0, 2.95)
        map.eulerAngles.y = wide ? -0.30 : -0.16
        sign.position = wide ? SCNVector3(-1.85, 0, 3.05) : SCNVector3(0.36, 0, 3.55)
        sign.eulerAngles.y = wide ? 0.16 : 0.05
        let k: SCNFloat = wide ? 1.12 : 1
        for n in [mail, map] { n.scale = SCNVector3(k, k, k) }
    }
    init(gold: SCNMaterial, dir: URL, paper: @escaping () -> SCNMaterial) {
        self.gold = gold
        self.dir = dir
        mat = paper
        for n in [mail, map, sign] { node.addChildNode(n) }
        map.addChildNode(sheetN)
        mail.name = "mail"
        map.name = "map"
        sign.name = "sign"
        spread(false)
        holder()
        easel()
        for (n, w, h) in [(mail, 1.9, 0.9), (map, 1.75, 0.75), (sign, 1.3, 0.7)] as [(SCNNode, CGFloat, CGFloat)] {  // 脚下的影
            let p = SCNPlane(width: w, height: h)
            let m = SCNMaterial()
            m.lightingModel = .constant
            m.diffuse.contents = RackArt.foot()
            m.writesToDepthBuffer = false
            p.materials = [m]
            let q = SCNNode(geometry: p)
            q.eulerAngles.x = -.pi / 2
            q.position = SCNVector3(0.03, 0.006, 0.02)
            q.castsShadow = false
            q.renderingOrder = 1
            n.addChildNode(q)
        }
    }
    private func wire(_ ls: [([SIMD3<Float>], Float)], into n: SCNNode) {
        var t = TubeShape()
        for (p, r) in ls { t.add(p, r: r, sides: 12) }
        let g = t.geometry()
        g.materials = [gold]
        let m = SCNNode(geometry: g)
        m.name = n.name
        n.addChildNode(m)
    }
    /// 信插：前后两道弧拱的细金架子，底下四颗小珠脚
    private func holder() {
        typealias P = SIMD3<Float>
        let w: Float = 0.62
        func arch(_ z: Float, _ h: Float, _ r: Float) -> [P] {
            (0...40).map {
                let u = Float($0) / 40 * 2 - 1
                return P(u * w, 0.05 + h * pow(max(0, 1 - pow(abs(u), 2.6)), 0.5), z)
            }
        }
        var ls: [([P], Float)] = [
            (arch(0.17, 0.30, 0), 0.013), (arch(0.17, 0.20, 0), 0.0075), (arch(-0.17, 0.62, 0), 0.013), (arch(-0.17, 0.50, 0), 0.0075),
        ]
        for z in [Float(-0.17), 0.17] { ls.append(([P(-w, 0.05, z), P(w, 0.05, z)], 0.012)) }
        for x in [-w, -w / 3, w / 3, w] { ls.append(([P(x, 0.05, -0.17), P(x, 0.05, 0.17)], 0.009)) }
        wire(ls, into: mail)
        for x in [-w, w] {
            for z in [Float(-0.17), 0.17] {
                let s = SCNSphere(radius: 0.032)
                s.materials = [gold]
                let n = SCNNode(geometry: s)
                n.name = "mail"
                n.simdPosition = P(x, 0.030, z)
                mail.addChildNode(n)
            }
        }
        let p = SCNPlane(width: 0.62, height: 0.17)
        p.materials = [mat()]
        tag.geometry = p
        tag.name = "mail"
        tag.position = SCNVector3(0, 0.135, 0.188)
        tag.castsShadow = false
        mail.addChildNode(tag)
    }
    private func easel() {
        typealias P = SIMD3<Float>
        wire(
            [
                ([P(-0.30, 0.005, 0.02), P(-0.30, 0.035, 0.05), P(0.30, 0.035, 0.05), P(0.30, 0.005, 0.02)], 0.010),
                ([P(-0.18, 0.03, 0.03), P(-0.12, 0.34, -0.06), P(0, 0.40, -0.07), P(0.12, 0.34, -0.06), P(0.18, 0.03, 0.03)], 0.009),
                ([P(0, 0.40, -0.07), P(0, 0.005, -0.24)], 0.009),
            ], into: sign)
        let p = SCNPlane(width: 1.02, height: 0.36)
        p.materials = [mat()]
        plateN.geometry = p
        plateN.name = "sign"
        plateN.position = SCNVector3(0, 0.215, 0.012)
        plateN.eulerAngles.x = -0.17
        sign.addChildNode(plateN)
        sign.isHidden = true
    }
    struct Art: @unchecked Sendable {
        var env: [(id: String, im: Any, col: CGColor)] = [], map: [Any] = [], n = 0, tag: Any?
        func up(_ f: (CGImage) -> Any?) -> Art {
            func g(_ a: Any) -> Any { CFGetTypeID(a as CFTypeRef) == CGImage.typeID ? f(a as! CGImage) ?? a : a }
            var x = self
            x.env = env.map { ($0.id, g($0.im), $0.col) }
            x.map = map.map(g)
            x.tag = tag.map(g)
            return x
        }
    }
    /// 台面上这些的图（后台画）。信封最多摆九封，多的挤在后面看不见，标签写全数
    nonisolated static func draw(_ d: LetterBox, waiting: [LetterSummary], dir: URL, land lu: URL) -> Art {
        var a = Art()
        a.n = waiting.count
        a.tag = RackArt.plate(RackText.current.unopened(a.n), nil, w: 0.62, h: 0.17)
        for (i, l) in waiting.prefix(9).enumerated() {
            let e = l.env ?? Envelope()
            a.env.append(
                (
                    l.id, RackArt.envelope(e, paper: paperURL(e, dir), stamp: LetterStore.local(dir, l.stamp), opened: false, w: i == 0 ? 1024 : 512),
                    RackArt.envColor(e)
                ))
        }
        let order = Dictionary(uniqueKeysWithValues: d.letters.map { ($0.id, $0.sent) })
        if !d.foot.isEmpty {
            let m = RackArt.leaflet(land: RackArt.landPath(lu), foot: d.foot.sorted { (order[$0.id] ?? 0) < (order[$1.id] ?? 0) }, w: 1260)
            a.map = (0..<3).map { m.cropping(to: CGRect(x: 420 * $0, y: 0, width: 420, height: 840))! }
        }
        return a
    }
    nonisolated static func paperURL(_ e: Envelope, _ dir: URL) -> URL? { e.custom.isEmpty ? named(e.paper, dir) : LetterStore.local(dir, e.custom) }
    nonisolated static func named(_ n: String, _ dir: URL) -> URL? {
        Bundle.module.url(forResource: n, withExtension: "webp", subdirectory: "Envelopes")
    }
    func set(_ d: LetterBox, _ art: Art) {
        if pool.isEmpty {
            for i in 0..<9 {
                let g = SCNBox(width: Self.ew, height: Self.eh, length: 0.014, chamferRadius: 0)
                let m = mat()
                let side = mat()
                g.materials = [m, side, side, side, side, side]
                let q = SCNNode(geometry: g)
                q.name = "mail"
                q.position = SCNVector3(
                    SCNFloat(i == 0 ? 0 : (seededRandom(i * 17 + 3) - 0.5) * 0.15),
                    SCNFloat(0.06 + Self.eh / 2 + (i == 0 ? 0 : seededRandom(i * 17 + 5) * 0.09)), SCNFloat(0.125 - CGFloat(i) * 0.031))
                q.eulerAngles = SCNVector3(-0.07, 0, i == 0 ? 0.012 : SCNFloat((seededRandom(i * 17 + 9) - 0.5) * 0.07))
                mail.addChildNode(q)
                pool.append(q)
            }
            for _ in 0..<3 {
                let g = SCNPlane(width: Self.pw, height: Self.ph)
                let m = mat()
                m.isDoubleSided = true
                g.materials = [m]
                let q = SCNNode(geometry: g)
                q.name = "map"
                sheetN.addChildNode(q)
                leaves.append(q)
            }
            unfold(0)
        }
        for (i, q) in pool.enumerated() {
            q.isHidden = i >= art.env.count
            if i < art.env.count {
                let m = q.geometry!.materials
                m[0].diffuse.contents = art.env[i].im
                m[1].diffuse.contents = art.env[i].col
            }
        }
        envs = Array(pool.prefix(art.env.count))
        mail.isHidden = art.n == 0
        tag.geometry!.firstMaterial!.diffuse.contents = art.tag
        map.isHidden = art.map.isEmpty
        for (k, im) in art.map.enumerated() { leaves[k].geometry!.firstMaterial!.diffuse.contents = im }
        tick(d)
    }
    private var pool: [SCNNode] = []
    /// 放回来的是哪封，最前面就是哪封（整套图随后再换）
    func front(_ im: Any, _ c: CGColor) {
        guard let m = pool.first?.geometry?.materials else { return }
        m[0].diffuse.contents = im
        m[1].diffuse.contents = c
    }
    static let pw: CGFloat = 0.46, ph: CGFloat = 0.92
    private var leaves: [SCNNode] = []
    let sheetN = SCNNode()
    /// 地图：0 折着立在台面上，1 完全摊平
    func unfold(_ t: CGFloat) {
        let a = 0.42 * (1 - t)
        var x = -Self.pw * cos(a) * 1.5
        for (k, q) in leaves.enumerated() {
            let s: CGFloat = k % 2 == 0 ? 1 : -1
            q.position = SCNVector3(SCNFloat(x + Self.pw * cos(a) / 2), SCNFloat(Self.ph / 2), 0)
            q.eulerAngles.y = SCNFloat(a * s)
            x += Self.pw * cos(a)
        }
    }
    /// 拿在手里时换一套灯（不吃窗格影子），放回去换回来
    func lift(_ n: SCNNode, _ on: Bool) {
        n.enumerateHierarchy { q, _ in
            q.categoryBitMask = on ? 8 : 1
            q.renderingOrder = on ? 30 : 0
            q.castsShadow = !on
        }
    }
    /// 路上那封还有多久：到分钟，变了才重画
    func tick(_ d: LetterBox) {
        let w = d.away
        let t = w.filter { $0.state == "transit" }.map(\.arrive).min()
        sign.isHidden = w.isEmpty
        guard !w.isEmpty else { return }
        let a = t == nil ? RackText.current.writing : RackText.current.onTheWay(w.count)
        var b: String? = nil
        if let t {
            let m = Int(max(0, (t / 1000 - Date().timeIntervalSince1970) / 60).rounded(.up))
            b = RackText.current.arrivesIn(m)
        }
        let s = a + (b ?? "")
        if s != signText {
            signText = s
            plateN.geometry!.firstMaterial!.diffuse.contents = RackArt.plate(a, b, w: 1.02, h: 0.36)
        }
    }
}
