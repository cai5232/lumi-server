import SceneKit

// 拆信：一封立体的信封。正面朝外时是地址、邮票；翻过来是口袋、盖子和封口。
// 先后：按一下封口 → 裂开、掉几粒蜡屑 → 盖子掀开 → 明信片露出一截 → 往上拉出来 → 信封往下落走。

/// 一封信封要用的图，后台先画好
struct EnvelopeArt: @unchecked Sendable {
    var front: Any, pocket: Any, flap: Any, inside: Any, lit: Any, sealT: Any?, sealB: Any?, seal: Any?
    static func draw(_ l: LetterSummary, dir: URL) -> EnvelopeArt {
        let e = l.env ?? Envelope()
        let pu = RackProps.paperURL(e, dir)
        let sh = RackArt.sheet(e, pu)
        let col = RackArt.envColor(e)
        let whole = RackArt.seal(e, RackProps.named(e.seal == "chop" ? "chop" : "wax_" + e.sealName, dir).flatMap { RackArt.load($0, max: 600) })
        let se = whole.map(RackArt.split)
        return EnvelopeArt(
            front: RackArt.envelope(e, paper: pu, stamp: LetterStore.local(dir, l.stamp), opened: false, w: 1280), pocket: RackArt.pocket(sh, col),
            flap: RackArt.flapTop(sh, col), inside: RackArt.inside(col), lit: RackArt.inside(col, lit: true), sealT: se?.0, sealB: se?.1, seal: whole)
    }
    func map(_ f: (CGImage) -> Any?) -> EnvelopeArt {
        func g(_ a: Any) -> Any { CFGetTypeID(a as CFTypeRef) == CGImage.typeID ? f(a as! CGImage) ?? a : a }
        return EnvelopeArt(
            front: g(front), pocket: g(pocket), flap: g(flap), inside: g(inside), lit: g(lit), sealT: sealT.map(g), sealB: sealB.map(g),
            seal: seal.map(g))
    }
}

final class EnvelopeNode {
    static let W: CGFloat = 1.5, H: CGFloat = 0.9375
    let node = SCNNode()  // 摆位置的
    let letter: LetterSummary, chop: Bool
    private let face = SCNNode(), back = SCNNode(), flap = SCNNode(), sealT = SCNNode(), sealB = SCNNode(), sealW = SCNNode(), pocket = SCNNode(),
        inner = SCNNode()
    let card = SCNNode()  // 里头那张明信片
    private var mats: [SCNMaterial] = [], crumbs: [(SCNNode, SIMD3<Float>, Float)] = []
    private let colors: [CGColor]

    init(_ l: LetterSummary, _ art: EnvelopeArt) {
        letter = l
        let e = l.env ?? Envelope()
        chop = e.seal == "chop"
        colors = e.sealColor.map { RackArt.hex($0) }
        func mat(_ c: Any?, dim: CGFloat = 1) -> SCNMaterial {
            let m = SCNMaterial()
            m.lightingModel = .lambert
            m.diffuse.contents = c
            m.multiply.contents = CGColor(gray: dim, alpha: 1)
            m.isDoubleSided = false
            m.diffuse.mipFilter = .linear
            m.diffuse.maxAnisotropy = 8
            mats.append(m)
            return m
        }
        let W = Self.W
        let H = Self.H
        func sheet(_ p: [CGPoint], _ z: CGFloat, _ m: SCNMaterial, flip: Bool = false) -> SCNNode {  // 点用 0–1、y 从上往下
            var v: [SCNVector3] = []
            var t: [CGPoint] = []
            for q in p {
                v.append(SCNVector3((q.x - 0.5) * W, (0.5 - q.y) * H, z))
                t.append(CGPoint(x: flip ? 1 - q.x : q.x, y: q.y))
            }
            var ix: [UInt16] = []
            for i in 1..<(p.count - 1) { ix += flip ? [0, UInt16(i), UInt16(i + 1)] : [0, UInt16(i + 1), UInt16(i)] }
            let g = SCNGeometry(
                sources: [
                    SCNGeometrySource(vertices: v), SCNGeometrySource(normals: v.map { _ in SCNVector3(0, 0, flip ? -1 : 1) }),
                    SCNGeometrySource(textureCoordinates: t),
                ], elements: [SCNGeometryElement(indices: ix, primitiveType: .triangles)])
            g.materials = [m]
            return SCNNode(geometry: g)
        }
        let all = [CGPoint(x: 0, y: 0), CGPoint(x: 1, y: 0), CGPoint(x: 1, y: 1), CGPoint(x: 0, y: 1)]
        face.addChildNode(sheet(all, 0.004, mat(art.front)))
        node.addChildNode(face)
        back.eulerAngles.y = .pi
        node.addChildNode(back)
        inner.addChildNode(sheet(all, 0.004, mat(art.inside)))
        back.addChildNode(inner)
        // 口袋：左右两片和下片合起来，顶上一个大 V；画成三块，折痕印在纸上
        let pm = mat(art.pocket)
        for q in [
            [CGPoint(x: 0, y: 0), CGPoint(x: 0.5, y: 0.56), CGPoint(x: 0, y: 1)],
            [CGPoint(x: 1, y: 0), CGPoint(x: 1, y: 1), CGPoint(x: 0.5, y: 0.56)],
            [CGPoint(x: 0, y: 1), CGPoint(x: 0.5, y: 0.56), CGPoint(x: 1, y: 1)],
        ] { pocket.addChildNode(sheet(q, 0.016, pm)) }
        back.addChildNode(pocket)
        let tri = [CGPoint(x: 0, y: 0), CGPoint(x: 1, y: 0), CGPoint(x: 0.5, y: 0.60)]
        let fo = sheet(tri, 0.0008, mat(art.flap))
        let fi = sheet(tri, -0.0008, mat(art.lit), flip: true)
        for q in [fo, fi] {
            q.position = SCNVector3(0, SCNFloat(-H / 2), 0)
            flap.addChildNode(q)
        }
        flap.position = SCNVector3(0, SCNFloat(H / 2), 0.021)
        back.addChildNode(flap)
        // 封口：沿一道毛边分成上下两半，上半跟着盖子走
        if let s1 = art.sealT, let s2 = art.sealB {
            let sw: CGFloat = chop ? 0.145 : 0.285
            let sh: CGFloat = chop ? 0.42 : 0.285
            for (n, im, par) in [(sealT, s1, flap), (sealB, s2, back), (sealW, art.seal ?? s1, back)] as [(SCNNode, Any, SCNNode)] {
                let g = SCNPlane(width: sw, height: sh)
                let m = mat(im)
                m.transparencyMode = .aOne
                m.writesToDepthBuffer = false
                g.materials = [m]
                n.geometry = g
                n.name = "seal"
                par.addChildNode(n)
            }
            sealT.position = SCNVector3(0, SCNFloat(-H * 0.60), 0.004)
            sealB.position = SCNVector3(0, SCNFloat(H / 2 - H * 0.60), 0.025)
            sealW.position = SCNVector3(0, SCNFloat(H / 2 - H * 0.60), 0.0265)
            sealT.isHidden = true
            sealB.isHidden = true
        }
        // 明信片
        let g = SCNBox(width: RackMetrics.cw * 0.9, height: RackMetrics.ch * 0.9, length: 0.004, chamferRadius: 0)
        let em = mat(CGColor(gray: 0.98, alpha: 1))
        g.materials = [mat(CGColor(gray: 0.96, alpha: 1)), em, mat(CGColor(gray: 0.98, alpha: 1)), em, em, em]
        card.geometry = g
        card.position = SCNVector3(0, SCNFloat(H * 0.46 - RackMetrics.ch * 0.45), 0.010)
        card.name = "pc"
        back.addChildNode(card)
        // 先后：都在虚化那两层之后画；同一封里按前后压
        node.enumerateHierarchy { n, _ in
            n.categoryBitMask = 8
            n.castsShadow = false
            n.renderingOrder = 30
            if n.name == nil { n.name = "env" }
        }
        sealT.renderingOrder = 33
        sealB.renderingOrder = 32
        sealW.renderingOrder = 33
    }
    func setCard(front: Any?, back b: Any?) {
        let m = card.geometry!.materials
        if let f = front { m[0].diffuse.contents = f }
        if let b { m[2].diffuse.contents = b }
    }

    // MARK: 一步一步

    var press: CGFloat = 0 {
        didSet {
            let s = SCNFloat(1 - 0.07 * press)
            for n in [sealT, sealB, sealW] { n.scale = SCNVector3(s, s, 1) }
        }
    }
    /// 裂开：下半块歪一点、往下挪一点
    var split: CGFloat = 0 {
        didSet {
            let w = split > 0
            if sealW.isHidden != w {
                sealW.isHidden = w
                sealT.isHidden = !w
                sealB.isHidden = !w
            }
            sealB.position.x = SCNFloat(0.004 * split)
            sealB.position.y = SCNFloat(Self.H / 2 - Self.H * 0.60 - 0.010 * split)
            sealB.eulerAngles.z = SCNFloat(-0.035 * split)
        }
    }
    /// 盖子：0 合着，1 整个翻上去。翻过一半压到明信片后面
    var lid: CGFloat = 0 {
        didSet {
            flap.eulerAngles.x = SCNFloat(-.pi * 1.012 * lid)
            flap.position.z = SCNFloat(lid > 0.5 ? 0.0062 : 0.021)
        }
    }
    /// 明信片往上抽了多少（按信封高算）
    var rise: CGFloat = 0 {
        didSet {
            card.position.y = SCNFloat(Self.H * 0.46 - RackMetrics.ch * 0.45 + Self.H * rise)
            card.eulerAngles.z = SCNFloat(0.010 * min(1, rise * 4) + 0.014 * rise)
        }
    }
    /// 信封自己往下落走（明信片留着）
    var fall: CGFloat = 0 {
        didSet {
            for n in [inner, pocket, flap, sealB] as [SCNNode] { n.opacity = 1 - max(0, (fall - 0.45) / 0.55) }
            let d = SCNFloat(-Self.H * 1.25 * fall * fall)
            inner.position.y = d
            pocket.position.y = d
            sealB.position.y = SCNFloat(Self.H / 2 - Self.H * 0.60 - 0.01) + d
            flap.position.y = SCNFloat(Self.H / 2) + d
            face.position.y = d
            face.opacity = fall > 0.02 ? 0 : 1
        }
    }

    /// 掉几粒蜡屑：先蹦一下再落
    func burst() {
        guard !chop else { return }
        for i in 0..<10 {
            let g = SCNBox(
                width: 0.010 + 0.016 * seededRandom(i * 3), height: 0.008 + 0.010 * seededRandom(i * 3 + 1), length: 0.004, chamferRadius: 0.002)
            let m = SCNMaterial()
            m.lightingModel = .lambert
            m.diffuse.contents = colors.isEmpty ? CGColor(gray: 0.4, alpha: 1) : colors[i % colors.count]
            g.materials = [m]
            let n = SCNNode(geometry: g)
            n.categoryBitMask = 8
            n.renderingOrder = 34
            n.position = SCNVector3((seededRandom(i * 5) - 0.5) * 0.20, Self.H / 2 - Self.H * 0.60 + (seededRandom(i * 7) - 0.5) * 0.03, 0.03)
            back.addChildNode(n)
            crumbs.append(
                (
                    n, SIMD3(Float(seededRandom(i * 11) - 0.5) * 0.9, Float(0.25 + 0.55 * seededRandom(i * 13)), 0.25),
                    Float(seededRandom(i * 17) - 0.5) * 22
                ))
        }
    }
    func fly(_ dt: CGFloat) -> Bool {
        guard !crumbs.isEmpty else { return false }
        let d = Float(dt)
        for i in crumbs.indices {
            crumbs[i].1.y -= 3.4 * d
            crumbs[i].0.simdPosition += crumbs[i].1 * d
            crumbs[i].0.eulerAngles.z += SCNFloat(crumbs[i].2 * d)
            crumbs[i].0.opacity = max(0, min(1, CGFloat(crumbs[i].0.simdPosition.y + 1.1) * 1.6))
        }
        if crumbs.allSatisfy({ $0.0.simdPosition.y < -1.1 }) {
            crumbs.forEach { $0.0.removeFromParentNode() }
            crumbs = []
        }
        return true
    }
}

extension RackArt {
    private static func fillPaper(_ c: CGContext, _ p: Any, _ r: CGRect) {
        if CFGetTypeID(p as CFTypeRef) == CGImage.typeID {
            c.interpolationQuality = .high
            c.draw(p as! CGImage, in: r)
        } else {
            c.setFillColor(p as! CGColor)
            c.fill(r)
        }
    }
    /// 信封里面：素的，往上一点点暗
    static func inside(_ col: CGColor, lit: Bool = false) -> CGImage {
        let c = ctx(512, 320)
        let r = CGRect(x: 0, y: 0, width: 512, height: 320)
        c.setFillColor(col)
        c.fill(r)
        c.setFillColor(CGColor(gray: 0, alpha: lit ? 0.05 : 0.20))
        c.fill(r)
        c.drawLinearGradient(
            CGGradient(colorsSpace: rgb, colors: [g(0, lit ? 0.16 : 0.30), g(0, 0)] as CFArray, locations: [0, 1])!, start: CGPoint(x: 0, y: 320),
            end: CGPoint(x: 0, y: lit ? 100 : 150), options: [])
        return c.makeImage()!
    }
    /// 口袋那一面：纸 + 两道斜折痕（一暗一亮）+ 盖子压出来的影
    static func pocket(_ p: Any, _ col: CGColor) -> CGImage {
        let W: CGFloat = 1280
        let H: CGFloat = 800
        let c = ctx(1280, 800)
        fillPaper(c, p, CGRect(x: 0, y: 0, width: W, height: H))
        let a = CGPoint(x: W / 2, y: H * 0.44)
        for x in [CGFloat(0), W] {
            for (o, v, w) in [(CGFloat(3), g(0, 0.22), CGFloat(5)), (-3, g(1, 0.30), 3)] {
                c.move(to: CGPoint(x: x, y: o))
                c.addLine(to: CGPoint(x: a.x, y: a.y + o))
                c.setStrokeColor(v)
                c.setLineWidth(w)
                c.strokePath()
            }
        }
        c.saveGState()
        c.setShadow(offset: CGSize(width: 0, height: -10), blur: 34, color: g(0, 0.40))
        c.move(to: CGPoint(x: -40, y: H + 20))
        c.addLine(to: CGPoint(x: W + 40, y: H + 20))
        c.addLine(to: CGPoint(x: W / 2, y: H * 0.41))
        c.closePath()
        c.setFillColor(col)
        c.fillPath()
        c.restoreGState()
        return c.makeImage()!
    }
    static func flapTop(_ p: Any, _ col: CGColor) -> CGImage {
        let W: CGFloat = 1280
        let H: CGFloat = 800
        let c = ctx(1280, 800)
        fillPaper(c, p, CGRect(x: 0, y: 0, width: W, height: H))
        c.drawLinearGradient(
            CGGradient(colorsSpace: rgb, colors: [g(1, 0.16), g(0, 0.10)] as CFArray, locations: [0, 1])!, start: CGPoint(x: 0, y: H),
            end: CGPoint(x: 0, y: H * 0.4), options: [])
        for (x, o) in [(CGFloat(0), CGFloat(5)), (W, -5)] {
            c.move(to: CGPoint(x: x + o, y: H))
            c.addLine(to: CGPoint(x: W / 2 + o * 0.2, y: H * 0.4 + 6))
            c.setStrokeColor(g(1, 0.5))
            c.setLineWidth(4)
            c.strokePath()
        }
        return c.makeImage()!
    }
    /// 封口：火漆是画好的图，字压进去；封签是纸条上盖一方朱印
    static func seal(_ e: Envelope, _ im: CGImage?) -> CGImage? {
        if e.seal == "chop" {
            let W: CGFloat = 204
            let H: CGFloat = 594
            let c = ctx(204, 594)
            if let im {
                c.draw(im, in: CGRect(x: 0, y: 0, width: W, height: H))
            } else {
                c.setFillColor(hex("#f3ead6"))
                c.fill(CGRect(x: 18, y: 0, width: W - 36, height: H))
            }
            let r = CGRect(x: 30, y: H / 2 - 72, width: 144, height: 144)
            c.setFillColor(hex(e.sealColor.first ?? "#9e2a1e", 0.92))
            c.fill(r)
            c.setStrokeColor(hex("#f3ead6"))
            c.setLineWidth(5)
            c.stroke(r.insetBy(dx: 12, dy: 12))
            line(c, e.sealGlyph, song(84), hex("#f3ead6"), x: W / 2, y: H / 2 - 30, align: 0.5)
            return c.makeImage()
        }
        let S: CGFloat = 400
        let c = ctx(400, 400)
        guard let im else { return nil }
        let k = S / CGFloat(max(im.width, im.height))
        let w = CGFloat(im.width) * k
        let h = CGFloat(im.height) * k
        c.draw(im, in: CGRect(x: (S - w) / 2, y: (S - h) / 2, width: w, height: h))
        let jin = e.sealName == "jin"
        let f = song(132)
        line(c, e.sealGlyph, f, jin ? hex("#fff0c8", 0.7) : g(1, 0.34), x: S / 2, y: S / 2 - 52, align: 0.5)
        line(c, e.sealGlyph, f, jin ? hex("#462d0a", 0.7) : g(0, 0.50), x: S / 2, y: S / 2 - 47, align: 0.5)
        return c.makeImage()
    }
    /// 沿毛边切成上下两半
    static func split(_ im: CGImage) -> (CGImage, CGImage) {
        let W = CGFloat(im.width)
        let H = CGFloat(im.height)
        let e: [(CGFloat, CGFloat)] = [(0, 0.53), (0.10, 0.49), (0.24, 0.55), (0.40, 0.48), (0.55, 0.55), (0.70, 0.47), (0.86, 0.54), (1, 0.50)]
        func half(_ top: Bool) -> CGImage {
            let c = ctx(im.width, im.height)
            c.move(to: CGPoint(x: 0, y: top ? H : 0))
            for (x, y) in e { c.addLine(to: CGPoint(x: x * W, y: (1 - y) * H)) }
            c.addLine(to: CGPoint(x: W, y: top ? H : 0))
            c.closePath()
            c.clip()
            c.draw(im, in: CGRect(x: 0, y: 0, width: W, height: H))
            return c.makeImage()!
        }
        return (half(true), half(false))
    }
    /// 信封纸面（背面、盖子用），按信封的比例铺满
    static func sheet(_ e: Envelope, _ u: URL?) -> CGImage {
        let c = ctx(1280, 800)
        c.interpolationQuality = .high
        paperIn(c, e, u, CGRect(x: 0, y: 0, width: 1280, height: 800))
        return c.makeImage()!
    }
}
