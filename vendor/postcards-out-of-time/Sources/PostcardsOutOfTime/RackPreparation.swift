import Metal
import SceneKit
import UIKit

// 点开那一刻在后台备好的东西：上回的单子、整座架子、墙、窗影、每张卡的两面、台面上几样、最前面两封信。
// 主线程只管把它挂上去。这一份备好之前，页先滑进来一面干净的墙。

final class RackPreparation: @unchecked Sendable {
    typealias Pair = (MTLTexture, MTLTexture)
    let dev: MTLDevice, queue: MTLCommandQueue
    var data = LetterBox(), rack: RackScene!, thumbs: [String: Pair] = [:], envs: [String: EnvelopeArt] = [:], props = RackProps.Art(),
        wall: RackArt.Wall!, gobo: WindowLight?, land: CGPath?
    private init(_ d: MTLDevice, _ q: MTLCommandQueue) {
        dev = d
        queue = q
    }

    /// 自己传：系统那个传图的不认颜色标记，画会发白
    static func tex(_ q: MTLCommandQueue, _ im: CGImage?) -> MTLTexture? {
        guard let im else { return nil }
        let w = im.width
        let h = im.height
        guard
            let c = CGContext(
                data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: RackArt.rgb,
                bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        else { return nil }
        c.draw(im, in: CGRect(x: 0, y: 0, width: w, height: h))
        let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm_srgb, width: w, height: h, mipmapped: true)
        d.usage = [.shaderRead]
        d.storageMode = .shared
        guard let t = q.device.makeTexture(descriptor: d), let p = c.data, let b = q.makeCommandBuffer(), let e = b.makeBlitCommandEncoder() else {
            return nil
        }
        t.replace(region: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0, withBytes: p, bytesPerRow: w * 4)
        e.generateMipmaps(for: t)
        e.endEncoding()
        b.commit()
        return t
    }
    /// 一张卡的两面
    static func both(_ q: MTLCommandQueue, _ c: RackCard, _ d: URL, w: Int) -> Pair? {
        let small = LetterStore.local(d, c.thumb)
        let full = LetterStore.local(d, c.art)
        let art = w <= 720 ? small ?? full : full ?? small
        guard let f = tex(q, art.flatMap { RackArt.front($0, w: w) } ?? RackArt.blank(w)),
            let b = tex(q, RackArt.back(c, stamp: LetterStore.local(d, c.stamp), w: w))
        else { return nil }
        return (f, b)
    }
    static func pairs(_ q: MTLCommandQueue, _ cs: [RackCard], _ d: URL, w: Int) async -> [String: Pair] {
        await withTaskGroup(of: (String, Pair?).self) { g in
            var it = cs.makeIterator()
            var o: [String: Pair] = [:]
            for _ in 0..<4 { if let c = it.next() { g.addTask(priority: .userInitiated) { (c.id, both(q, c, d, w: w)) } } }
            while let (i, t) = await g.next() {
                if let t { o[i] = t }
                if let c = it.next() { g.addTask(priority: .userInitiated) { (c.id, both(q, c, d, w: w)) } }
            }
            return o
        }
    }
    static func envelope(_ q: MTLCommandQueue, _ l: LetterSummary, _ d: URL) -> EnvelopeArt { EnvelopeArt.draw(l, dir: d).map { tex(q, $0) } }
    static func shelf(_ q: MTLCommandQueue, _ d: LetterBox, _ w: [LetterSummary], _ dir: URL, _ land: URL) -> RackProps.Art {
        RackProps.draw(d, waiting: w, dir: dir, land: land).up { tex(q, $0) }
    }

    static func make(_ src: LetterStore, night: Bool, size: CGSize, sky: Daylight) async throws -> RackPreparation? {
        guard let dv = MTLCreateSystemDefaultDevice(), let q = dv.makeCommandQueue() else { return nil }
        let p = RackPreparation(dv, q)
        if let c = src.cached(), !c.letters.isEmpty {
            p.data = c
        } else {
            p.data = try await src.load()
            await src.fetch(p.data.files)
        }
        let d = p.data
        let dir = src.dir
        let lu = src.land
        let wide = size.width > size.height
        let cards = d.opened.map { RackCard($0) }
        let two = Array(d.arrived.prefix(2))
        async let wall = Task.detached(priority: .userInitiated) { RackArt.wall(wide: wide) }.value
        async let gobo = Task.detached(priority: .userInitiated) { WindowLight(dv, q) }.value
        async let ps = Task.detached(priority: .userInitiated) { shelf(q, d, d.arrived, dir, lu) }.value
        async let es = Task.detached(priority: .userInitiated) { two.map { ($0.id, envelope(q, $0, dir)) } }.value
        async let ld = Task.detached(priority: .userInitiated) { RackArt.landPath(lu) }.value
        async let th = pairs(q, cards, dir, w: 576)
        let r = RackScene(dir: dir, cards: cards)
        r.night = night
        r.angle = r.rest
        if size.height > 10 { r.aspect = size.width / size.height }
        p.rack = r
        p.wall = await wall
        p.gobo = await gobo
        r.backdrop = p.wall
        r.sky = sky
        r.gobo = p.gobo
        p.props = await ps
        r.props.set(d, p.props)
        for (k, e) in await es { p.envs[k] = e }
        p.land = await ld
        p.thumbs = await th
        for (i, c) in r.cards.enumerated() { if let t = p.thumbs[c.id] { r.setArt(i, front: t.0, back: t.1) } }
        // 先在看不见的地方画一小张：着色器大头在这儿编掉
        let n = SCNRenderer(device: dv, options: nil)
        n.scene = r.scene
        n.pointOfView = r.cam
        n.autoenablesDefaultLighting = false
        _ = n.snapshot(
            atTime: 0, with: CGSize(width: 120, height: max(60, 120 * size.height / max(1, size.width))), antialiasingMode: .multisampling4X)
        return p
    }
}

/// 慢了自己退一档：先把影子的取样减半、光束收掉，再把影子图减半，最后把像素略降。退过的档这台机器记着
@MainActor
final class QualityTuner {
    static let key = "PostcardsOutOfTime.quality"
    private(set) var level = UserDefaults.standard.integer(forKey: key) { didSet { UserDefaults.standard.set(level, forKey: Self.key) } }
    private var late = 0, n = 0, strikes = 0
    /// 每画一帧记一笔：隔了多久、该隔多久
    func note(_ gap: Double, want: Double) -> Bool {
        n += 1
        if gap > want * 1.7 { late += 1 }
        guard n >= 120 else { return false }
        let bad = Double(late) / Double(n) > 0.16
        n = 0
        late = 0
        strikes = bad ? strikes + 1 : 0
        guard strikes >= 2, level < 3 else { return false }
        strikes = 0
        level += 1
        return true
    }
    static func apply(_ l: Int, _ r: RackScene, _ v: SCNView, scale s: CGFloat) {
        r.thrift = l
        v.contentScaleFactor = l >= 3 ? s * 0.8 : s
    }
}

/// SceneKit 那条线程上数帧：隔多久画完一张
final class FrameMeter: NSObject, SCNSceneRendererDelegate, @unchecked Sendable {
    private let lock = NSLock()
    private var last = 0.0, on = false, buf: [Double] = [], all: [Double] = []
    func renderer(_ r: any SCNSceneRenderer, didRenderScene s: SCNScene, atTime t: TimeInterval) {
        let n = CACurrentMediaTime()
        lock.lock()
        guard on else {
            lock.unlock()
            return
        }
        if last > 0, n - last < 0.4 {
            buf.append(n - last)
            if all.count < 12000 { all.append((n - last) * 1000) }
        }
        last = n
        lock.unlock()
    }
    func take() -> [Double] {
        lock.lock()
        defer { lock.unlock() }
        let b = buf
        buf = []
        return b
    }
    /// 只数「正在动」的时候：停着时偶尔补画一帧，中间的空档不是卡
    func go() {
        lock.lock()
        on = true
        last = 0
        lock.unlock()
    }
    func rest() {
        lock.lock()
        on = false
        last = 0
        lock.unlock()
    }
    func clear() {
        lock.lock()
        all = []
        buf = []
        last = 0
        lock.unlock()
    }
    var report: [Double] {
        lock.lock()
        defer { lock.unlock() }
        return all.sorted()
    }
}
