import CoreText
import ImageIO
import Metal
import SceneKit

// 明信片架：小店柜台上那种会转的木货架，刷漆，一面两列五层，每格压着几张，前挡板上贴地名。卡照真明信片 15 × 10 厘米（这里 1 = 10 厘米）。
// 这份只管搭东西、算位置，手势和动画在 RackPage.swift。

struct RackCard: Equatable {
    var id: String, sent: Double, place: String, year: Int?, era: String, back: String, mark: String, to: String, frm: String, thumb: String?,
        art: String?, stamp: String?  // 后三样是图的路径
    init(_ l: LetterSummary, _ f: Letter? = nil) {
        let e = f?.env ?? l.env ?? Envelope()
        id = l.id
        sent = l.sent
        place = l.place ?? f?.place ?? ""
        year = l.year
        era = l.era ?? ""
        back = f?.back ?? ""
        mark = e.ring + "｜" + e.mid
        to = e.to
        frm = e.from
        thumb = l.art
        art = f?.art ?? l.art
        stamp = l.stamp ?? f?.stamp
    }
}

enum RackMetrics {
    static let cw: CGFloat = 1.5, ch: CGFloat = 1.0, ct: CGFloat = 0.012
    static let pitch: CGFloat = 1.42  // 层高
    static let rail: CGFloat = 1.50  // 卡背后靠着的那根细杆
    static let tray: CGFloat = 1.84  // 架子的半宽（四根立柱站在这儿）
    static let lip: CGFloat = 0.17  // 前面那道细栏多高
    static let lean: CGFloat = 0.17  // 卡往后靠多少
    static let thick: CGFloat = 0.045  // 玻璃多厚
    static let pull: CGFloat = 0.25  // 先往上提多少，才过得了细栏
}

func seededRandom(_ s: Int) -> CGFloat {
    var x = UInt64(bitPattern: Int64(s)) &* 0x9E3779B97F4A7C15 &+ 0x632BE59BD9B4E019
    x ^= x >> 29
    x = x &* 0xBF58476D1CE4E5B9
    x ^= x >> 32
    return CGFloat(x % 10000) / 10000
}

struct TubeShape {
    var v: [SCNVector3] = [], n: [SCNVector3] = [], idx: [UInt32] = []
    typealias P = SIMD3<Float>
    /// 拐角磨圆
    static func round(_ p: [P], _ r: Float, closed: Bool = false) -> [P] {
        guard p.count > 2 else { return p }
        var out: [P] = []
        let c = p.count
        for i in 0..<c {
            if !closed && (i == 0 || i == c - 1) {
                out.append(p[i])
                continue
            }
            let a = p[(i + c - 1) % c]
            let b = p[i]
            let d = p[(i + 1) % c]
            let ra = min(r, simd_length(a - b) / 2)
            let rd = min(r, simd_length(d - b) / 2)
            let s = b + simd_normalize(a - b) * ra
            let e = b + simd_normalize(d - b) * rd
            for k in 0...6 {
                let t = Float(k) / 6
                out.append((1 - t) * (1 - t) * s + 2 * t * (1 - t) * b + t * t * e)
            }
        }
        return out
    }
    mutating func add(_ pts: [P], r: Float, sides: Int = 10, closed: Bool = false, caps: Bool = true) {
        let c = pts.count
        guard c > 1 else { return }
        var t: [P] = []
        for i in 0..<c {
            let a = closed ? pts[(i + c - 1) % c] : pts[max(0, i - 1)]
            let b = closed ? pts[(i + 1) % c] : pts[min(c - 1, i + 1)]
            t.append(simd_normalize(b - a))
        }
        var u = simd_normalize(simd_cross(t[0], abs(t[0].y) < 0.9 ? P(0, 1, 0) : P(1, 0, 0)))
        let base = UInt32(v.count)
        let rings = closed ? c + 1 : c
        for i in 0..<rings {
            let k = i % c
            u = simd_normalize(u - t[k] * simd_dot(u, t[k]))
            let w = simd_cross(t[k], u)
            for s in 0..<sides {
                let a = Float(s) / Float(sides) * 2 * .pi
                let d = cos(a) * u + sin(a) * w
                let q = pts[k] + d * r
                v.append(SCNVector3(q.x, q.y, q.z))
                n.append(SCNVector3(d.x, d.y, d.z))
            }
        }
        for i in 0..<(rings - 1) {
            for s in 0..<sides {
                let a = base + UInt32(i * sides + s)
                let b = base + UInt32(i * sides + (s + 1) % sides)
                let c2 = a + UInt32(sides)
                let d = b + UInt32(sides)
                idx += [a, b, c2, b, d, c2]
            }
        }
        if caps && !closed {
            for (i, sgn) in [(0, Float(-1)), (c - 1, Float(1))] {
                let nn = t[i] * sgn
                let o = UInt32(v.count)
                v.append(SCNVector3(pts[i].x, pts[i].y, pts[i].z))
                n.append(SCNVector3(nn.x, nn.y, nn.z))
                for s in 0..<sides {
                    let q = v[Int(base) + i * sides + s]
                    v.append(q)
                    n.append(SCNVector3(nn.x, nn.y, nn.z))
                }
                for s in 0..<sides {
                    let a = o + 1 + UInt32(s)
                    let b = o + 1 + UInt32((s + 1) % sides)
                    idx += sgn > 0 ? [o, a, b] : [o, b, a]
                }
            }
        }
    }
    func geometry() -> SCNGeometry {
        SCNGeometry(
            sources: [SCNGeometrySource(vertices: v), SCNGeometrySource(normals: n)],
            elements: [SCNGeometryElement(indices: idx, primitiveType: .triangles)])
    }
}

/// 一条侧影绕竖轴旋一圈（盘、杆、球都用它）；纹理坐标 v 沿着侧影走，着色器靠它认边
func latheShape(_ p: [(r: Float, y: Float, nr: Float, ny: Float, v: Float)], seg: Int = 180) -> SCNGeometry {
    var v: [SCNVector3] = []
    var n: [SCNVector3] = []
    var t: [CGPoint] = []
    var idx: [UInt32] = []
    for s in 0...seg {
        let a = Float(s) / Float(seg) * 2 * .pi
        let c = cos(a)
        let d = sin(a)
        for q in p {
            v.append(SCNVector3(q.r * d, q.y, q.r * c))
            n.append(SCNVector3(q.nr * d, q.ny, q.nr * c))
            t.append(CGPoint(x: CGFloat(s) / CGFloat(seg), y: CGFloat(q.v)))
        }
    }
    let m = UInt32(p.count)
    for s in 0..<UInt32(seg) {
        for k in 0..<(m - 1) {
            let a = s * m + k
            let b = a + 1
            let c = a + m
            let d = c + 1
            idx += [a, c, b, b, c, d]
        }
    }
    return SCNGeometry(
        sources: [SCNGeometrySource(vertices: v), SCNGeometrySource(normals: n), SCNGeometrySource(textureCoordinates: t)],
        elements: [SCNGeometryElement(indices: idx, primitiveType: .triangles)])
}
/// 盘的边：上下各磨一道小圆角，中间直壁。v 从 0（下棱）到 1（上棱）
func rimShape(_ R: CGFloat, _ h: CGFloat) -> SCNGeometry {
    let R = Float(R)
    let h = Float(h)
    let b = h * 0.36
    var p: [(r: Float, y: Float, nr: Float, ny: Float, v: Float)] = []
    for k in 0...6 {
        let a = Float(k) / 6 * .pi / 2
        p.append((R - b + b * sin(a), b - b * cos(a), sin(a), -cos(a), 0.30 * Float(k) / 6))
    }
    for k in 0...6 {
        let a = Float(k) / 6 * .pi / 2
        p.append((R - b + b * cos(a), h - b + b * sin(a), cos(a), sin(a), 0.70 + 0.30 * Float(k) / 6))
    }
    return latheShape(p)
}
func faceShape(_ r0: CGFloat, _ r1: CGFloat, _ y: CGFloat, up: Bool) -> SCNGeometry {
    let n: Float = up ? 1 : -1
    let a = (r: Float(r0), y: Float(y), nr: Float(0), ny: n, v: Float(0))
    let b = (r: Float(r1), y: Float(y), nr: Float(0), ny: n, v: Float(1))
    return latheShape(up ? [b, a] : [a, b])
}
func rodShape(_ r: CGFloat, _ y0: CGFloat, _ y1: CGFloat) -> SCNGeometry {
    latheShape([(Float(r), Float(y0), 1, 0, 0), (Float(r), Float(y1), 1, 0, 1)], seg: 48)
}

// MARK: 场景

/// 在后台搭好、之后只在主线程动，所以不锁在主线程上
final class RackScene: @unchecked Sendable {
    let scene = SCNScene(), cam = SCNNode(), turn = SCNNode()  // turn：整个架子，绕竖轴转
    private(set) var cards: [RackCard] = [], nodes: [SCNNode] = []
    private(set) var slots: [(face: Int, tier: Int, col: Int)] = []
    private(set) var tiers = 5
    private let back = SCNNode(), floor = SCNNode(), ground = SCNNode(), frameN = SCNNode(), sun = SCNNode(), amb = SCNNode(), fill = SCNNode(),
        hand = SCNNode(), lamp = SCNNode(), shade = SCNNode(), prism = SCNNode(), beams = SCNNode()
    private let goldM = SCNMaterial(), faceM = SCNMaterial(), rimM = SCNMaterial(), stoneM = SCNMaterial(), table = SCNMaterial(),
        backM = SCNMaterial(), beamM = SCNMaterial(), prismM = SCNMaterial(), signM = SCNMaterial()
    private(set) var props: RackProps!
    private var under: [SCNNode] = [], tags: [SCNNode] = []  // 同一格里后面那张、前挡板上的小标签
    var backdrop: RackArt.Wall? { didSet { light() } }
    /// 这会儿的天光。换一下只动几盏灯和几个颜色，不重搭
    var sky = Daylight(Date()) { didSet { if sky != oldValue { shine() } } }
    var gobo: WindowLight? { didSet { light() } }
    let step: CGFloat = .pi / 2, rest: CGFloat = -0.15
    var baseY: CGFloat { -CGFloat(tiers - 1) * RackMetrics.pitch - RackMetrics.ch / 2 - 0.50 }
    var night = false {
        didSet {
            light()
            if held > 0 { glow(held) }
        }
    }  // 手里正拿着东西时切日夜，它那盏灯也跟着换
    var aspect: CGFloat = 402.0 / 874.0 {
        didSet {
            if aspect != oldValue {
                frame()
                if (oldValue > 1) != wide {
                    props.spread(wide)
                    light()
                }
            }
        }
    }
    /// 横着的宽窗口：整座架子立在屋子中间
    var wide: Bool { aspect > 1 }
    let dir: URL
    /// 镜头看的高度：六层以内整座都在画面里；更高的架子，look 0 看着台面，1 看到顶
    var look: CGFloat = 0 { didSet { frame() } }
    var shown: CGFloat { CGFloat(wide ? tiers : min(6, tiers)) }
    var spare: CGFloat { wide ? 0 : CGFloat(max(0, tiers - 6)) * RackMetrics.pitch }
    var midY: CGFloat { -CGFloat(tiers - 1) * RackMetrics.pitch + (shown - 1) / 2 * RackMetrics.pitch - 0.16 + spare * look }

    init(dir: URL, cards list: [RackCard]) {
        self.dir = dir
        arrange(list)
        build()
        frame()
        light()
    }
    /// 四面摊匀：新的在正面左上，一面看完往右转一面。一面五层摆满了就往上加层
    private func arrange(_ list: [RackCard]) {
        cards = list.sorted { $0.sent > $1.sent }
        slots = []
        let n = cards.count
        tiers = max(5, Int(ceil(Double(n) / 8)))
        var left = n
        for f in 0..<4 {
            let even = Int(ceil(Double(left) / Double(4 - f)))
            let take = f == 0 ? min(left, max(even, 8)) : even
            for k in 0..<take { slots.append((f, k / 2, k % 2)) }
            left -= take
        }
    }
    /// 拆了新信、多了一张卡：重新摆一遍；层数变了连架子一起重搭
    func restock(_ list: [RackCard]) {
        let t = tiers
        arrange(list)
        if tiers != t {
            stand.childNodes.forEach { $0.removeFromParentNode() }
            erect()
            put()
            frame()
        }
        stock()
        for m in papers.allObjects { stamp(m) }
    }

    /// 这一层玻璃的上表面
    func shelf(_ t: Int) -> CGFloat { -CGFloat(t) * RackMetrics.pitch - RackMetrics.ch / 2 }
    private let stand = SCNNode(), stuff = SCNNode()
    /// 台面、底影、台面上的东西跟着架子脚走
    private func put() {
        floor.position = SCNVector3(0, SCNFloat(baseY), 0)
        ground.position = SCNVector3(0, SCNFloat(baseY + 0.004), 0)
        props.node.position = floor.position
    }
    private func build() {
        let root = scene.rootNode
        root.addChildNode(turn)
        turn.addChildNode(stand)
        turn.addChildNode(stuff)
        glass()
        stoneM.lightingModel = .blinn
        stoneM.diffuse.contents = RackArt.marble()
        stoneM.specular.contents = CGColor(gray: 0.25, alpha: 1)
        stoneM.shininess = 0.6
        signM.lightingModel = .blinn
        signM.diffuse.contents = RackArt.plaque(RackText.current.title)
        signM.specular.contents = CGColor(gray: 0.35, alpha: 1)
        signM.shininess = 0.5
        signM.writesToDepthBuffer = false
        erect()
        stock()
        room()
        put()
    }
    private func erect() {
        let turn = stand
        let T = Float(RackMetrics.tray)
        let R = Float(RackMetrics.rail)
        let L = Float(RackMetrics.lip)
        let b = Float(baseY)
        let top: Float = 0.70
        let foot = b + 0.235
        typealias P = SIMD3<Float>
        func rot(_ p: P, _ f: Int) -> P {
            let a = Float(f) * .pi / 2
            return P(p.x * cos(a) + p.z * sin(a), p.y, -p.x * sin(a) + p.z * cos(a))
        }
        var t = TubeShape()
        var beads: [(P, Float)] = []
        for f in 0..<4 {
            func line(_ p: [P], _ r: Float, _ fil: Float = 0) { t.add((fil > 0 ? TubeShape.round(p, fil) : p).map { rot($0, f) }, r: r, sides: 12) }
            line([P(T, foot, T), P(T, top, T)], 0.023)  // 立柱
            for k in 0..<tiers {
                let y = Float(shelf(k))
                line([P(-T, y + L, T), P(T, y + L, T)], 0.0095)  // 前面一道细栏
                line([P(-R, y + 0.64, R), P(R, y + 0.64, R)], 0.008)
                line([P(R, y + 0.64, R), P(T, y + 0.64, T)], 0.008)  // 卡背后的细杆，四角斜着连到立柱
                line([P(0, y, T), P(0, y + L, T)], 0.0085)
                beads.append((rot(P(0, y + L + 0.012, T), f), 0.021))  // 栏中间一颗小珠
                beads.append((rot(P(T, y - 0.02, T), f), 0.047))
                beads.append((rot(P(T, y + L, T), f), 0.032))  // 立柱上的节
            }
            line([P(-T, top, T), P(T, top, T)], 0.013)
            line([P(-T, top - 0.07, T), P(T, top - 0.07, T)], 0.008)  // 檐下两道线
            // 法式的弧拱：两头先平着出去，再提上来，中间一段平缓
            var arc: [P] = []
            for i in 0...64 {
                let u = Float(i) / 64 * 2 - 1
                let a = abs(u)
                arc.append(P(u * T, top + 0.66 * pow(max(0, 1 - pow(a, 2.5)), 0.62), T))
            }
            line(arc, 0.015)
            // 两边的卷草：从柱头往里卷一圈
            for s in [Float(-1), 1] {
                var c: [P] = []
                for i in 0...70 {
                    let u = Float(i) / 70
                    let a = u * 2 * .pi * 1.35
                    let q = 0.19 * pow(1 - u, 0.8) + 0.020
                    c.append(P(s * (T - 0.30 + 0.0 + q * cos(a + 2.5)), top + 0.205 + q * sin(a + 2.5) * 0.95, T))
                }
                line(c, 0.0095)
            }
            // 拱顶的蝴蝶结：路易十六那种细缎带
            let ay = top + 0.66 as Float
            for s in [Float(-1), 1] {
                var l: [P] = []
                for i in 0...40 {
                    let a = Float(i) / 40 * 2 * .pi
                    let q = 0.155 * (1 - cos(a))
                    l.append(P(s * q * (1 + 0.06 * sin(a)), ay + 0.045 + 0.088 * sin(a) * (0.35 + q * 2.6), T + 0.02))
                }
                line(l, 0.0105)
                var d: [P] = []
                for i in 0...24 {
                    let u = Float(i) / 24
                    d.append(P(s * (0.02 + 0.21 * u + 0.035 * sin(u * 6.0)), ay + 0.035 - 0.15 * u + 0.030 * sin(u * 6.0), T + 0.02))
                }
                line(d, 0.0095)
            }
            beads.append((rot(P(0, ay + 0.045, T + 0.025), f), 0.032))
            beads.append((rot(P(T, top + 0.105, T), f), 0.052))
            beads.append((rot(P(T, top + 0.180, T), f), 0.022))  // 柱头
            beads.append((rot(P(T, foot + 0.02, T), f), 0.055))
        }
        frameN.geometry = t.geometry()
        frameN.geometry!.materials = [goldM]
        turn.addChildNode(frameN)
        let bd = SCNNode()
        for (p, q) in beads {
            let g = SCNSphere(radius: CGFloat(q))
            g.segmentCount = 20
            let n = SCNNode(geometry: g)
            n.simdPosition = p
            bd.addChildNode(n)
        }
        let one = bd.flattenedClone()
        one.geometry?.materials = [goldM]
        turn.addChildNode(one)
        // 清玻璃层板
        for k in 0..<tiers {
            let g = SCNBox(width: 2 * RackMetrics.tray - 0.06, height: RackMetrics.thick, length: 2 * RackMetrics.tray - 0.06, chamferRadius: 0)
            g.materials = [rimM, rimM, rimM, rimM, faceM, faceM]
            let n = SCNNode(geometry: g)
            n.position = SCNVector3(0, SCNFloat(shelf(k) - RackMetrics.thick / 2), 0)
            n.castsShadow = false
            n.renderingOrder = 2
            turn.addChildNode(n)
        }
        // 白大理石底座，下面一圈缩进去的金
        for (w, h, y) in [(2 * RackMetrics.tray + 0.30, 0.13, baseY + 0.170), (2 * RackMetrics.tray + 0.12, 0.055, baseY + 0.078)]
            as [(CGFloat, CGFloat, CGFloat)]
        {
            let g = SCNBox(width: w, height: h, length: w, chamferRadius: 0.022)
            g.chamferSegmentCount = 4
            g.materials = [stoneM]
            let n = SCNNode(geometry: g)
            n.position = SCNVector3(0, SCNFloat(y), 0)
            turn.addChildNode(n)
        }
        let ring = SCNNode(geometry: rimShape(1.45, 0.05))
        ring.geometry!.materials = [goldM]
        ring.position = SCNVector3(0, SCNFloat(baseY), 0)
        turn.addChildNode(ring)
        // 白瓷椭圆牌，四面都有
        for f in 0..<4 {
            let g = SCNPlane(width: 1.86, height: 0.465)
            g.materials = [signM]
            let n = SCNNode(geometry: g)
            let a = CGFloat(f) * .pi / 2
            let z = RackMetrics.tray + 0.012
            n.position = SCNVector3(SCNFloat(z * sin(a)), SCNFloat(top) + 0.315, SCNFloat(z * cos(a)))
            n.eulerAngles.y = SCNFloat(a)
            n.castsShadow = false
            n.renderingOrder = 3
            turn.addChildNode(n)
        }
    }
    private struct Goods { let card: SCNNode, under: [SCNNode], tag: SCNNode }
    private var goods: [String: Goods] = [:]
    /// 卡：每格后面还压着同一张，前挡板上一条小标签。已经在架上的只挪地方，新来的才新做
    private func stock() {
        let keep = Set(cards.map(\.id))
        for (k, g) in goods where !keep.contains(k) {
            ([g.card, g.tag] + g.under).forEach { $0.removeFromParentNode() }
            goods[k] = nil
        }
        nodes = []
        under = []
        tags = []
        for (i, c) in cards.enumerated() {
            func make() -> Goods {
                let edge = paper()
                let f = paper()
                let bk = paper()
                func box() -> SCNNode {
                    let g = SCNBox(width: RackMetrics.cw, height: RackMetrics.ch, length: RackMetrics.ct, chamferRadius: 0)
                    g.materials = [f, edge, bk, edge, edge, edge]
                    return SCNNode(geometry: g)
                }
                let p = SCNPlane(width: 1.06, height: 0.135)
                let m = paper()
                m.diffuse.contents = RackArt.tag(c)
                m.specular.contents = CGColor(gray: 0.3, alpha: 1)
                p.materials = [m]
                let t = SCNNode(geometry: p)
                t.castsShadow = false
                let x = Goods(card: box(), under: [box(), box()], tag: t)
                ([x.card, x.tag] + x.under).forEach { stuff.addChildNode($0) }
                goods[c.id] = x
                return x
            }
            let g = goods[c.id] ?? make()
            let s = slots[i]
            let a = CGFloat(s.face) * .pi / 2
            g.card.name = "c\(i)"
            nodes.append(g.card)
            tags.append(g.tag)
            for (k, n) in g.under.enumerated() {
                let p = slotPose(i, deep: CGFloat(k + 1))
                n.simdPosition = p.p
                n.simdOrientation = p.q
                n.name = "x"
                under.append(n)
            }
            g.tag.simdPosition = Y(a).act(SIMD3(Float((CGFloat(s.col) - 0.5) * 1.66), Float(shelf(s.tier) + 0.058), Float(RackMetrics.tray + 0.016)))
            g.tag.eulerAngles.y = SCNFloat(a)
            place(i)
        }
    }
    private func room() {
        let root = scene.rootNode
        // 台面
        let fl = SCNFloor()
        fl.reflectivity = 0.06
        fl.reflectionFalloffEnd = 2.0
        fl.reflectionResolutionScaleFactor = 0.5
        fl.reflectionCategoryBitMask = 1
        fl.length = 14
        fl.width = 60
        fl.materials = [table]
        floor.geometry = fl
        floor.castsShadow = false
        floor.categoryBitMask = 1 | 4
        root.addChildNode(floor)
        let gp = SCNPlane(width: 7.6, height: 7.6)
        let gm = SCNMaterial()
        gm.lightingModel = .constant
        gm.diffuse.contents = RackArt.ground()
        gm.writesToDepthBuffer = false
        gp.materials = [gm]
        ground.geometry = gp
        ground.eulerAngles.x = -.pi / 2
        ground.castsShadow = false
        ground.renderingOrder = 1
        turn.addChildNode(ground)
        props = RackProps(gold: goldM, dir: dir) { [unowned self] in self.paper() }
        root.addChildNode(props.node)
        // 玻璃折在台面上的一小道虹
        let pp = SCNPlane(width: 2.3, height: 1.5)
        prismM.lightingModel = .constant
        prismM.diffuse.contents = WindowLight.rainbow()
        prismM.writesToDepthBuffer = false
        pp.materials = [prismM]
        prism.geometry = pp
        prism.castsShadow = false
        prism.renderingOrder = 1
        prism.categoryBitMask = 4
        root.addChildNode(prism)
        // 斜进来的光束：在架子后头、墙前头，顺着视线一段段问「这儿照不照得到」
        beamM.lightingModel = .constant
        beamM.blendMode = .add
        beamM.writesToDepthBuffer = false
        beamM.readsFromDepthBuffer = true
        beamM.diffuse.contents = CGColor(gray: 0, alpha: 1)
        beams.castsShadow = false
        beams.renderingOrder = -5
        beams.categoryBitMask = 4
        root.addChildNode(beams)
        beamM.shaderModifiers = [
            .fragment: """
            #pragma arguments
            texture2d<float, access::sample> gb;
            float3 lr;
            float3 lu;
            float3 lt;
            float3 bc;
            #pragma body
            constexpr sampler gs(filter::linear, mip_filter::linear, address::clamp_to_edge);
            float3 wp = (scn_frame.inverseViewTransform * float4(_surface.position, 1.0)).xyz;
            float3 wd = normalize(wp - (scn_frame.inverseViewTransform * float4(0.0, 0.0, 0.0, 1.0)).xyz);
            float sum = 0.0;
            for (int i = 0; i < 6; i++) { float3 q = wp - wd * (float(i) * 1.40 + 0.5) - lt; float2 g = float2(dot(q, lr), dot(q, lu)); sum += gb.sample(gs, float2(0.5 + g.x * 0.5, 0.5 - g.y * 0.5), level(3.4)).r; }
            sum = saturate(sum / 6.0);
            _output.color = float4(bc * sum * sum, 0.0);
            """
        ]
        // 店里：虚掉的那张照片，挂在镜头远处
        backM.lightingModel = .lambert
        back.renderingOrder = -10
        back.castsShadow = false
        root.addChildNode(back)
        for (n, l) in [(sun, SCNLight()), (amb, SCNLight()), (fill, SCNLight()), (hand, SCNLight()), (lamp, SCNLight())] {
            n.light = l
            root.addChildNode(n)
        }
        let sp = SCNPlane(width: RackMetrics.cw * 1.36, height: RackMetrics.ch * 1.54)
        let sm = SCNMaterial()
        sm.lightingModel = .constant
        sm.diffuse.contents = RackArt.softShadow()
        sm.writesToDepthBuffer = false
        sm.readsFromDepthBuffer = false
        sp.materials = [sm]
        shade.geometry = sp
        shade.castsShadow = false
        shade.renderingOrder = 23
        shade.categoryBitMask = 8
        let c = SCNCamera()
        c.zNear = 0.5
        c.zFar = 80
        c.projectionDirection = .vertical
        c.fieldOfView = 34
        cam.camera = c
        root.addChildNode(cam)
    }
    private static let depthArgs = """
        #pragma arguments
        float nt;
        float zf;
        float zb;
        float wx;
        float3 sc;
        float3 ac;
        #pragma body
        float dep = smoothstep(zf, zb, -_surface.position.z);
        """ + "\n"
    /// 玻璃照见的屋子：一扇亮窗（wx 是它这会儿在哪边，sc 是阳光的颜色）、对面一条窄灯、头顶一片天光。按镜头坐标算，架子转、亮处不跟着转
    private static let room = """
        float3 n = normalize(_surface.normal);
        float3 vw = normalize(-_surface.position);
        if (dot(n, vw) < 0.0) { n = -n; }
        float3 rf = reflect(-vw, n);
        float fres = 0.04 + 0.96 * pow(1.0 - saturate(dot(n, vw)), 5.0);
        float wq = rf.x - wx;
        float win = smoothstep(-0.30, -0.20, wq) * (1.0 - smoothstep(0.20, 0.30, wq)) * smoothstep(-0.35, -0.2, rf.y);
        win *= 1.0 - 0.75 * smoothstep(0.035, 0.015, abs(wq));
        float bar = smoothstep(0.05, 0.02, abs(rf.x + wx * 1.15));
        float sky = smoothstep(0.25, 0.95, rf.y);
        """ + "\n"
    /// 平面：正对着几乎看不见，斜过去才浮出一层反光
    private static let faceS =
        "#pragma transparent\n" + depthArgs + room + """
            float shine = saturate(win * 0.9 + sky * 0.75 + bar * 0.5);
            float aD = saturate(fres * 0.42 + 0.025) * (0.30 + 0.70 * shine) + 0.012;
            float aN = saturate(fres * (0.012 + 0.22 * saturate(win * (0.22 + 1.2 * abs(wx)) + sky * 0.75 + bar * 0.5)) + 0.002);
            float3 cD = mix(float3(0.74, 0.84, 0.88) * mix(float3(1.0), ac, 0.6), mix(mix(float3(1.0), ac, 0.5), sc, saturate(win * 1.2)), shine);
            float3 cN = mix(float3(0.80, 0.86, 0.90), sc, win);
            float al = mix(aD, aN * (1.0 - 0.6 * dep), nt);
            _output.color = float4(mix(cD, cN, nt) * al, al);
            """
    /// 磨过的边：上下两道细亮棱，中间是玻璃自己的深处（白天一点点冷青，夜里黑），窗光在边上拉成一道
    private static let rimS =
        "#pragma transparent\n" + depthArgs + room + """
            float v = _surface.diffuseTexcoord.y;
            float mid = 1.0 - abs(2.0 * v - 1.0);
            float crest = smoothstep(0.62, 0.95, abs(2.0 * v - 1.0));
            float az = n.x;
            float glow = exp(-pow((az - wx * 0.9) / 0.17, 2.0)) + 0.55 * exp(-pow((az + wx * 1.2) / 0.07, 2.0)) + 0.30 * exp(-pow((az + wx * 0.2) / 0.05, 2.0));
            float3 deepD = mix(float3(0.46, 0.60, 0.61), float3(0.78, 0.87, 0.88), smoothstep(0.1, 0.95, mid) * (0.55 + 0.45 * saturate(glow)));
            float3 cD = mix(deepD * mix(float3(1.0), ac, 0.6), mix(float3(1.0), sc, saturate(glow)), saturate(crest * 0.85 + glow * 0.75 * mid));
            float aD = mix(0.62, 0.95, saturate(crest + glow)) * (1.0 - 0.55 * dep);
            float3 cN = float3(0.010, 0.014, 0.017) + sc * (glow * (0.25 + 0.75 * mid) * 0.75 + crest * (0.20 + 0.60 * saturate(glow)));
            float aN = saturate(0.35 + glow + crest) ;
            float a = mix(aD, aN, nt);
            _output.color = float4(mix(cD, cN * (1.0 - 0.75 * dep), nt) * a, a);
            """
    /// 浅金：香槟色，亮处近白、暗处是蜜，不发铜红
    private static let goldS =
        depthArgs + room + """
            float up = smoothstep(-0.85, 0.75, rf.y * 0.75 - rf.x * 0.45);
            float up2 = smoothstep(-0.85, 0.75, rf.y * 0.75 + rf.x * wx * 0.72);
            up = up2;
            win = smoothstep(-0.34, -0.14, wq) * (1.0 - smoothstep(0.14, 0.34, wq)) * smoothstep(-0.45, -0.1, rf.y);
            float3 cD = mix(float3(0.330, 0.196, 0.070), float3(0.880, 0.690, 0.375), up);
            cD *= mix(float3(1.0), ac, 0.35);
            cD = mix(cD, float3(1.0, 0.955, 0.85) * mix(ac, sc, saturate(win * 1.3)), saturate(win * 0.92 + sky * 0.50 + bar * 0.5));
            float3 cN = float3(0.020, 0.014, 0.007) + up * float3(0.150, 0.112, 0.062) + (win * 0.95 * sc + bar * 0.55 + sky * 0.30) * float3(1.0, 0.86, 0.62);
            _output.color.rgb = mix(mix(cD, float3(0.93, 0.915, 0.89) * ac, dep * 0.78), cN * (1.0 - 0.80 * dep), nt);
            """
    private func glass() {
        for (m, s) in [(faceM, Self.faceS), (rimM, Self.rimS)] {
            m.lightingModel = .constant
            m.diffuse.contents = CGColor(gray: 1, alpha: 1)
            m.transparency = 0.99
            m.isDoubleSided = true
            m.writesToDepthBuffer = false
            m.shaderModifiers = [.fragment: s]
        }
        goldM.lightingModel = .constant
        goldM.shaderModifiers = [.fragment: Self.goldS]
    }
    private var papers = NSHashTable<SCNMaterial>.weakObjects()
    private func stamp(_ m: SCNMaterial) {
        m.setValue(Float(night ? 1 : 0), forKey: "nt")
        m.setValue(Float(camZ - 0.4), forKey: "zf")
        m.setValue(Float(camZ + 1.5), forKey: "zb")
        tint(m)
    }
    /// 屋里的光是什么颜色：一百多张卡共用这一个点，钟点走的时候只改它
    private let airTex: MTLTexture? = {
        let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba32Float, width: 1, height: 1, mipmapped: false)
        d.usage = .shaderRead
        d.storageMode = .shared
        return MTLCreateSystemDefaultDevice()?.makeTexture(descriptor: d)
    }()
    private lazy var airDot: SCNMaterialProperty? = airTex.map {
        let p = SCNMaterialProperty(contents: $0)
        p.minificationFilter = .nearest
        p.magnificationFilter = .nearest
        p.mipFilter = .none
        return p
    }
    private func tint(_ m: SCNMaterial) {
        if papers.contains(m) { return }
        func v(_ c: SIMD3<Float>) -> NSValue { NSValue(scnVector3: SCNVector3(SCNFloat(c.x), SCNFloat(c.y), SCNFloat(c.z))) }
        m.setValue(Float(glint), forKey: "wx")
        m.setValue(v(sunL), forKey: "sc")
        m.setValue(v(airL), forKey: "ac")
    }
    private static func lin(_ c: SIMD3<Float>) -> SIMD3<Float> { SIMD3(pow(c.x, 2.2), pow(c.y, 2.2), pow(c.z, 2.2)) }
    /// 亮窗在反光里偏哪边；阳光、屋里的光给着色器用的那份（线性的）。没有直射光的时候亮窗照见的是天
    private var glint: Double { -0.10 + sin(sky.side * 1.05) * 0.60 }
    private var sunL: SIMD3<Float> {
        let a = Self.lin(sky.moon ? SIMD3(0.86, 0.88, 0.96) : sky.low)
        let b = Self.lin(sky.moon ? SIMD3(0.88, 0.92, 1.0) : sky.sun)
        return a + (b - a) * min(1, sky.sunK)
    }
    private var airL: SIMD3<Float> { Self.lin(sky.air) * (0.55 + 0.45 * sky.airK) }
    private func paper() -> SCNMaterial {
        let m = SCNMaterial()
        m.lightingModel = .blinn
        m.diffuse.contents = CGColor(srgbRed: 0.985, green: 0.984, blue: 0.98, alpha: 1)
        m.specular.contents = CGColor(gray: 0.10, alpha: 1)
        m.shininess = 0.35
        m.diffuse.mipFilter = .linear
        m.diffuse.maxAnisotropy = 8
        m.shaderModifiers = [
            .fragment:
                "#pragma arguments\nfloat nt;\nfloat zf;\nfloat zb;\ntexture2d<float, access::sample> at;\n#pragma body\nfloat dep = smoothstep(zf, zb, -_surface.position.z);\nfloat3 ac = at.read(uint2(0, 0)).rgb;\n_output.color.rgb = mix(mix(_output.color.rgb, float3(0.93, 0.93, 0.935) * ac, dep * 0.90), _output.color.rgb * (1.0 - 0.999 * dep), nt);"
        ]
        if let airDot { m.setValue(airDot, forKey: "at") }
        papers.add(m)
        stamp(m)
        return m
    }

    /// 换白天黑夜的底子
    private func light() {
        for m in nodes.flatMap({ $0.geometry!.materials }) { m.specular.contents = CGColor(gray: night ? 0.05 : 0.14, alpha: 1) }
        table.shaderModifiers = [
            .fragment:
                "#pragma transparent\n#pragma arguments\nfloat cz;\n#pragma body\nfloat k = 1.0 - smoothstep(cz + 1.2, cz + 7.0, -_surface.position.z);\n_output.color = float4(_output.color.rgb * k, k);\n"
        ]
        table.setValue(Float(camZ), forKey: "cz")
        table.lightingModel = .lambert
        table.diffuse.contents =
            night ? CGColor(srgbRed: 0.40, green: 0.41, blue: 0.44, alpha: 1) : CGColor(srgbRed: 0.972, green: 0.970, blue: 0.966, alpha: 1)
        (floor.geometry as? SCNFloor)?.reflectivity = night ? 0.14 : 0.08
        ground.opacity = night ? 0 : 1
        floor.opacity = 1
        if let b = backdrop {
            backM.diffuse.contents = b.base
            backM.normal.contents = b.bump
            backM.emission.contents = b.sky
        } else {
            backM.diffuse.contents = CGColor(gray: 0.95, alpha: 1)
            backM.emission.contents = CGColor(gray: 0, alpha: 1)
        }
        backM.lightingModel = .lambert
        backM.multiply.contents = CGColor(gray: night ? 0.30 : 1, alpha: 1)
        backM.shaderModifiers = [
            .surface: "#pragma declaration\n" + WindowLight.rainS
                + "#pragma arguments\nfloat3 skT;\nfloat3 skB;\nfloat wet;\nfloat3 sz;\n#pragma body\nfloat2 uv = _surface.diffuseTexcoord;\nfloat3 sk = mix(skT, skB, smoothstep(0.15, 0.80, uv.y));\nif (wet > 0.01) { float rn = mrRain(float2(uv.x * sz.x, -uv.y * sz.y)); sk *= mix(1.0, 0.80 + 0.42 * smoothstep(0.30, 0.78, rn), wet); }\n_surface.emission.rgb = _surface.emission.r * sk;\n"
        ]
        stoneM.multiply.contents = night ? CGColor(srgbRed: 0.17, green: 0.155, blue: 0.135, alpha: 1) : CGColor(gray: 1, alpha: 1)
        signM.multiply.contents = night ? CGColor(srgbRed: 0.93, green: 0.925, blue: 0.915, alpha: 1) : CGColor(gray: 1, alpha: 1)
        scene.background.contents = CGColor(gray: 0, alpha: 1)
        back.categoryBitMask = 4
        floor.categoryBitMask = 4
        sun.light!.categoryBitMask = 1 | 4
        fill.light!.categoryBitMask = 1 | 4
        amb.light!.categoryBitMask = 1 | 4 | 8
        lamp.light!.categoryBitMask = night ? 1 : 1 | 4  // 夜里小灯只照架子，墙和台面留着黑
        hand.light!.categoryBitMask = 8
        for n in nodes where n.categoryBitMask != 8 { n.categoryBitMask = 1 | 2 }  // 8 = 手里那张，别收走它的灯
        amb.light!.type = .ambient
        fill.light!.type = .directional
        fill.eulerAngles = SCNVector3(-0.35, -0.95, 0)
        hand.light!.type = .directional
        hand.eulerAngles = SCNVector3(-0.25, -0.2, 0)
        let l = lamp.light!
        l.type = .spot
        l.spotInnerAngle = wide ? 0 : 4
        l.spotOuterAngle = wide ? 68 : 50
        l.castsShadow = false
        lamp.position = SCNVector3(2.2, SCNFloat(midY) + 12, 15)
        lamp.look(at: SCNVector3(0, SCNFloat(midY) + 0.5, 0))
        let s = sun.light!
        s.type = .spot
        let a = 2 * atan(Double(reach) / Self.far) * 180 / .pi
        s.spotInnerAngle = a
        s.spotOuterAngle = a
        s.castsShadow = true
        s.shadowMode = .forward
        s.shadowMapSize = CGSize(width: (wide ? 4096 : 2048) >> (thrift > 1 ? 1 : 0), height: (wide ? 4096 : 2048) >> (thrift > 1 ? 1 : 0))
        s.shadowSampleCount = thrift > 0 ? 6 : 10
        s.shadowRadius = 2.4
        s.shadowColor = CGColor(gray: 0, alpha: 1)
        s.shadowBias = 2.5
        s.zNear = Self.far - (wide ? 24 : 17)
        s.zFar = Self.far + (wide ? 26 : 19)
        s.automaticallyAdjustsShadowProjection = false
        s.gobo?.contents = gobo?.tex
        s.gobo?.mipFilter = .linear
        shine()
    }
    static let far = 56.0
    private var reach: Float { wide ? 18 : WindowLight.reach }
    /// 照这会儿的钟点打光
    private func shine() {
        func c(_ v: SIMD3<Float>) -> CGColor { CGColor(srgbRed: CGFloat(v.x), green: CGFloat(v.y), blue: CGFloat(v.z), alpha: 1) }
        let k = sky
        let L = k.dir
        let t = SIMD3<Float>(0.2, Float(midY) - 0.3, 0.4)
        let p = t + L * Float(Self.far)
        gobo?.draw(k, reach: reach)
        sun.position = SCNVector3(SCNFloat(p.x), SCNFloat(p.y), SCNFloat(p.z))
        sun.look(at: SCNVector3(SCNFloat(t.x), SCNFloat(t.y), SCNFloat(t.z)))
        sun.light!.color = c(night && !k.moon ? k.sun * 0.6 + SIMD3(repeating: 0.4) : k.sun)
        sun.light!.intensity =
            0.5 + CGFloat(k.sunK) * (k.moon ? (night ? 520 : 170) : (night ? 900 : 430 + 300 * CGFloat(1 - min(1, max(0, (k.el - 3) / 16)))))
        amb.light!.color = c(k.air)
        amb.light!.intensity = night ? 3 : (865 - 60 * CGFloat(k.dusk)) * CGFloat(k.airK)
        if wide, k.haze > 0 {  // 横窗口的墙上没有窗：阴天、雨雪全靠墙上那片窗光看出来。屋里压暗一点点，光留住
            let h = CGFloat(k.haze)
            if !night {
                amb.light!.intensity *= 1 - 0.07 * h
                let t =
                    k.wet > 0.01
                    ? SIMD3<Float>(0.885, 0.915, 1.0) : k.flake > 0.01 ? SIMD3<Float>(0.935, 0.955, 1.0) : SIMD3<Float>(0.955, 0.935, 1.0)
                amb.light!.color = c(k.air + (t - k.air) * Float(h) * 0.62)
            }
            sun.light!.intensity = max(sun.light!.intensity, h * (k.moon ? (night ? 420 : 190) : (night ? 520 : 330)))
        }
        fill.light!.color = c(k.low)
        fill.light!.intensity = 0.5 + (night ? 0 : 95 * CGFloat(k.airK) + 420 * CGFloat(k.dusk))
        lamp.light!.color =
            night
            ? CGColor(srgbRed: 1, green: 0.988, blue: 0.975, alpha: 1)
            : CGColor(srgbRed: 1, green: wide ? 0.90 : 0.885, blue: wide ? 0.885 : 0.765, alpha: 1)
        lamp.light!.intensity = 0.5 + (night ? 420 + 430 * CGFloat(k.lamp) : 760 * CGFloat(k.lamp))  // 灯不关到零：关到零显卡要重认一遍，会顿
        hand.light!.color = c(SIMD3(1, 0.995, 0.988) * 0.85 + (k.sunK > 0.3 && !k.moon ? k.sun : SIMD3(repeating: 1)) * 0.15)
        glow(held)
        func w(_ c: SIMD3<Float>) -> NSValue { NSValue(scnVector3: SCNVector3(SCNFloat(c.x), SCNFloat(c.y), SCNFloat(c.z))) }
        func v(_ c: SIMD3<Float>) -> NSValue {
            let q = Self.lin(c)
            return NSValue(scnVector3: SCNVector3(SCNFloat(q.x), SCNFloat(q.y), SCNFloat(q.z)))
        }
        if night {
            backM.multiply.contents = k.moon ? CGColor(gray: 0.30, alpha: 1) : CGColor(srgbRed: 0.13, green: 0.15, blue: 0.18, alpha: 1)
            table.diffuse.contents =
                k.moon ? CGColor(srgbRed: 0.40, green: 0.41, blue: 0.44, alpha: 1) : CGColor(srgbRed: 0.24, green: 0.27, blue: 0.32, alpha: 1)
        }
        let dim: Float = night ? 0 : 1
        backM.setValue(v(k.top * dim), forKey: "skT")
        backM.setValue(v(k.low * dim), forKey: "skB")
        backM.setValue(k.wet, forKey: "wet")
        backM.setValue(NSValue(scnVector3: wide ? SCNVector3(25.6, 16, 0) : SCNVector3(10.8, 19.2, 0)), forKey: "sz")
        for m in [faceM, rimM, goldM] { stamp(m) }
        var q = SIMD4<Float>(airL, 1)
        airTex?.replace(region: MTLRegionMake2D(0, 0, 1, 1), mipmapLevel: 0, withBytes: &q, bytesPerRow: 16)
        if night != paperNight || camZ != paperZ {
            paperNight = night
            paperZ = camZ
            for m in papers.allObjects { stamp(m) }
        }
        let a = k.side * 1.05
        let z = -sin(a)
        prism.opacity = CGFloat(k.prism) * (night ? 0.34 : 0.80)
        prism.isHidden = k.prism < 0.01
        prism.position = SCNVector3(SCNFloat(z * 0.95), SCNFloat(baseY + 0.008), 4.35)
        prism.simdOrientation = simd_quatf(angle: -.pi / 2, axis: SIMD3(1, 0, 0)) * simd_quatf(angle: Float(a * 0.42), axis: SIMD3(0, 0, 1))
        let lr = simd_normalize(simd_cross(SIMD3<Float>(0, 1, 0), L))
        let lu = simd_cross(L, lr)
        beamM.setValue(w(lr / reach), forKey: "lr")
        beamM.setValue(w(lu / reach), forKey: "lu")
        beamM.setValue(w(t), forKey: "lt")
        beamM.setValue(
            w(
                Self.lin(night && !k.moon ? k.sun * 0.35 + SIMD3(0.60, 0.63, 0.65) : k.sun) * Float(k.beam)
                    * (night ? (k.moon ? 0.040 : 0.018) : 0.15)), forKey: "bc")
        if let g = gobo, beamG == nil {
            let q = SCNMaterialProperty(contents: g.tex)
            beamG = q
            beamM.setValue(q, forKey: "gb")
        }
        beams.isHidden = gobo == nil || k.beam < 0.01 || thrift > 0
    }
    private var beamG: SCNMaterialProperty?, paperNight = false, paperZ: CGFloat = 0
    private var held: CGFloat = 0
    /// 省着画：0 全开，1 影子取样减半、不画光束，2 影子图也减半
    var thrift = 0 { didSet { if thrift != oldValue { light() } } }
    /// 屏上横着正好装下一面加一点边
    private func frame() {
        let wide: CGFloat = 5.0 * (1 + 0.135 * (shown - 5))
        let fov = cam.camera!.fieldOfView * .pi / 180
        camZ = RackMetrics.tray + (self.wide ? 10.3 + 1.42 * CGFloat(tiers - 5) : wide / aspect) / 2 / tan(fov / 2)
        table.setValue(Float(camZ), forKey: "cz")
        let wz: CGFloat = -4.9
        let d = camZ - wz
        let h = 2 * d * tan(fov / 2)
        let ra: CGFloat = self.wide ? 1.6 : 9.0 / 16
        let bw = max(h * aspect, h * ra) * 1.02
        let bp = SCNPlane(width: bw, height: bw / ra)
        bp.materials = [backM]
        back.geometry = bp
        back.position = SCNVector3(0, SCNFloat(midY), SCNFloat(wz))
        let bq = SCNPlane(width: bp.width * 0.97, height: bp.height * 0.97)
        bq.materials = [beamM]
        beams.geometry = bq
        beams.position = SCNVector3(0, SCNFloat(midY), SCNFloat(wz + 0.5))
        cam.position = SCNVector3(0, midY, camZ)
        cam.eulerAngles = SCNVector3(0, 0, 0)
        if camZ != paperZ {
            paperZ = camZ
            for m in [faceM, rimM, goldM] + papers.allObjects { stamp(m) }
        }  // 远近变了，卡上那层雾也要跟着
    }
    private(set) var camZ: CGFloat = 12

    // MARK: 位置

    var angle: CGFloat = 0 { didSet { turn.eulerAngles.y = SCNFloat(angle) } }
    struct Pose { var p: SIMD3<Float>, q: simd_quatf }
    private func X(_ a: CGFloat) -> simd_quatf { simd_quatf(angle: Float(a), axis: SIMD3(1, 0, 0)) }
    private func Y(_ a: CGFloat) -> simd_quatf { simd_quatf(angle: Float(a), axis: SIMD3(0, 1, 0)) }
    private func Z(_ a: CGFloat) -> simd_quatf { simd_quatf(angle: Float(a), axis: SIMD3(0, 0, 1)) }

    /// 卡在格子里（架子自己的坐标）；up 往上提多少
    var sway: CGFloat = 0  // 转得急、停得急，卡在格子里跟着歪一点
    func slotPose(_ i: Int, up: CGFloat = 0, deep: CGFloat = 0) -> Pose {
        let s = slots[i]
        let a = CGFloat(s.face) * step
        let calm = 1 - min(1, up / RackMetrics.pull)
        let q = i * 7 + Int(deep) * 131
        let lean = -RackMetrics.lean + 0.10 * (1 - calm)
        let jr =
            ((seededRandom(q + 2) - 0.5) * (deep > 0 ? 0.030 : 0.012) + (deep > 0 ? 0 : sway * (0.55 + 0.9 * seededRandom(q + 3))))
            * (deep > 0 ? 1 : calm)
        let x = (CGFloat(s.col) - 0.5) * 1.66 + (seededRandom(q + 1) - 0.5) * (deep > 0 ? 0.05 : 0.02)
        let rise = deep > 0 ? seededRandom(q + 5) * 0.022 : 0
        let y = shelf(s.tier) + 0.004 + RackMetrics.ch / 2 * cos(lean) + up + rise
        let z = RackMetrics.rail + 0.022 + RackMetrics.ch * sin(RackMetrics.lean) + (2 - deep) * 0.019 - RackMetrics.ch / 2 * sin(-lean)
        let p = Y(a).act(SIMD3(Float(x), Float(y), Float(z)))
        return Pose(p: p, q: Y(a) * X(lean) * Z(jr))
    }
    /// 正对着镜头的程度：1 正面，0 侧面，负的在背后
    func facing(_ i: Int, _ ang: CGFloat) -> CGFloat { cos(CGFloat(slots[i].face) * step + ang) }
    /// 拿到眼前：正对镜头（世界坐标）
    var heldPose: Pose {
        let fov = cam.camera!.fieldOfView * .pi / 180
        let need = heldHeight  // 竖屏卡占屏宽 88%，横窗口占屏高一半
        let d = need / 2 / tan(fov / 2)
        return Pose(p: SIMD3(0, Float(midY + heldUp), Float(camZ - d)), q: simd_quatf(angle: 0, axis: SIMD3(0, 1, 0)))
    }
    /// 鼠标底下那张抬起来多少
    var peek: [Int: CGFloat] = [:]
    func place(_ i: Int) {
        let s = slotPose(i, up: peek[i] ?? 0)
        let n = nodes[i]
        n.simdPosition = s.p
        n.simdOrientation = s.q
    }

    /// 眼前那一层，屏高等于多少
    var heldHeight: CGFloat { wide ? RackMetrics.ch / 0.50 : RackMetrics.cw / 0.885 / aspect }
    /// 架子正面那一层，屏高等于多少
    var frontHeight: CGFloat { 2 * (camZ - RackMetrics.tray) * tan(cam.camera!.fieldOfView * .pi / 360) }
    /// 手里那样比正中高多少
    var heldUp: CGFloat { wide ? 0.20 : 0.42 }
    /// 抽出来的一路：0 在格子里，lift 以前往上提，1 到眼前。spin 是绕竖边翻了多少
    static let lift: CGFloat = 0.26
    func hold(_ i: Int, _ k: CGFloat, spin: CGFloat, dy: CGFloat = 0, tilt: CGFloat = 0) {
        let n = nodes[i]
        let toRack = turn.simdConvertTransform(matrix_identity_float4x4, from: nil)
        let L = Self.lift
        func world(_ s: Pose) -> Pose {
            let q = turn.simdOrientation
            return Pose(p: q.act(s.p), q: q * s.q)
        }
        let w: Pose
        if k <= L {
            w = world(slotPose(i, up: RackMetrics.pull * max(0, k) / L))
        } else {
            let a = world(slotPose(i, up: RackMetrics.pull))
            let b = heldPose
            let u = Float((k - L) / (1 - L))
            // 先朝外走再往中间靠，不从别的卡身上擦过去
            let nrm = a.q.act(SIMD3<Float>(0, 0, 1))
            let c1 = a.p + nrm * 1.6
            let c2 = b.p - SIMD3<Float>(0, 0, 2.2)
            let v = 1 - u
            var p = v * v * v * a.p
            p += 3 * v * v * u * c1
            p += 3 * v * u * u * c2
            p += u * u * u * b.p
            w = Pose(p: p, q: simd_slerp(a.q, b.q, min(1, u * 1.15)))
        }
        let q = w.q * simd_quatf(angle: Float(tilt), axis: SIMD3(1, 0, 0)) * Y(spin)
        var m = simd_float4x4(q)
        m.columns.3 = SIMD4(w.p.x, w.p.y + Float(dy), w.p.z, 1)
        n.simdTransform = toRack * m
    }
    /// 拿到眼前的那张单独有一点光（夜里那盏灯照不到镜头跟前），白天背后垫一层软影，从白墙上浮起来
    func carry(_ i: Int?, _ k: CGFloat, spin: CGFloat = 0) {
        for (j, n) in nodes.enumerated() {
            let m = j == i ? 8 : 1 | 2
            if n.categoryBitMask != m { n.categoryBitMask = m }
            n.renderingOrder = j == i ? 30 : 0
            n.castsShadow = j != i
        }
        glow(k)
        if let i, k > 0.001 { lay(nodes[i].simdWorldPosition, k, spin) } else { shade.removeFromParentNode() }
    }
    /// 手里那样东西背后的软影
    func lay(_ t: SIMD3<Float>, _ k: CGFloat, _ spin: CGFloat) {
        do {
            if shade.parent == nil { scene.rootNode.addChildNode(shade) }
            shade.opacity = (night ? 0 : 0.9) * k * k
            shade.scale.x = SCNFloat(0.12 + 0.88 * abs(cos(spin)))
            shade.simdPosition = t + SIMD3(0.03, -0.07, -0.12)
        }
    }
    func unlay() { shade.removeFromParentNode() }
    /// 手里那样东西的灯：从架上拿起来那一下亮度要接得上，不从黑里来
    func glow(_ k: CGFloat) {
        held = k
        hand.light!.intensity = night ? 640 + 210 * k : 230 + 130 * k
    }
    // MARK: 虚化：架子单独拍一张、虚掉，垫在手里那张后面（手里那张的边还是利落的）

    private var blur: BackdropBlur?
    private let veil = [SCNNode(), SCNNode()]
    /// 拍一张现在的架子（不含手里那张），虚成两档；只往显卡排活，不等它
    func shoot(_ dev: MTLDevice, _ q: MTLCommandQueue, size: CGSize) {
        if blur == nil { blur = BackdropBlur(dev, scene: scene) }
        guard let t = blur!.shoot(q, cam: cam, size: size) else { return }
        // 这两块底只造一回，往后光换图：每回新造一块，显卡就得重新认一遍，拿起来那下会顿
        let key = "\(night) \(size) \(cam.camera!.fieldOfView)"
        veil.forEach {
            $0.isHidden = false
            $0.opacity = 0
        }
        guard key != veilKey else { return }
        veilKey = key
        let z: CGFloat = 6
        let h = 2 * z * tan(cam.camera!.fieldOfView * .pi / 360)
        for (k, n) in veil.enumerated() {
            let p = SCNPlane(width: h * aspect, height: h)
            let m = SCNMaterial()
            m.lightingModel = .constant
            m.diffuse.contents = t[k]
            m.multiply.contents = CGColor(gray: night ? 0.28 : 1, alpha: 1)
            if !night {
                m.shaderModifiers = [.fragment: "_output.color.rgb = mix(_output.color.rgb, float3(0.965, 0.968, 0.975) * _output.color.a, 0.40);"]
            }
            m.readsFromDepthBuffer = false
            m.writesToDepthBuffer = false
            p.materials = [m]
            n.geometry = p
            n.castsShadow = false
            n.renderingOrder = 20 + k
            n.categoryBitMask = 8
            n.position = SCNVector3(0, 0, -z)
            if n.parent == nil { cam.addChildNode(n) }
        }
    }
    private var veilKey = ""
    func unveil() { veil.forEach { $0.isHidden = true } }
    func defocus(_ k: CGFloat) {
        func st(_ a: CGFloat, _ b: CGFloat) -> CGFloat {
            let x = max(0, min(1, (k - a) / (b - a)))
            return x * x * (3 - 2 * x)
        }
        veil[0].opacity = st(0, 0.55)
        veil[1].opacity = st(0.35, 1)
    }

    // MARK: 图

    func setArt(_ i: Int, front: Any?, back: Any?) {
        let m = nodes[i].geometry!.materials
        if let f = front { m[0].diffuse.contents = f }
        if let b = back { m[2].diffuse.contents = b }
    }
}

#if canImport(UIKit)
    typealias SCNFloat = Float
#else
    typealias SCNFloat = CGFloat
#endif
