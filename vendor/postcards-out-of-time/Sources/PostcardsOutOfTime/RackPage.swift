import Metal
import SceneKit
import UIKit

// 整页。
// · 架子：左右拨着转；点一张抽出来；点它或横着拖它翻面；往下拉、点空白插回去。
// · 信插（没拆的）：点一下抽出最前面那封；横着拖翻面、往上推换下一封、往下拉放回去；翻到背面点一下封口就拆，
//   盖子掀开、明信片露出一截，往上拉（或点一下）抽出来，信封落走，这张明信片从此上架。
// · 明信片底下「展开信纸」看全文；随信的歌在旁边，点一下放、再点停；随信的东西落在下面。
// · 地图：点一下拿到眼前摊平，就是足迹。
// 只在有变化的时候画；停了就停，离开窗口也停。

@MainActor
final class RackPage: UIView, UIGestureRecognizerDelegate {
    let src: LetterStore
    private let job: Task<RackPreparation?, Error>
    private var dev: MTLDevice!, queue: MTLCommandQueue!
    private(set) var data = LetterBox(), rack: RackScene!
    private let scn = SCNView(frame: .zero, options: nil), meter = FrameMeter(), tune0 = QualityTuner()
    var night: Bool {
        didSet {
            if night != oldValue {
                paint()
                spare?.removeFromSuperview()
                spare = nil
                sheets = []
                lay()
                refit(0)
            }
        }
    }
    var onReady: (() -> Void)?, onExit: (() -> Void)?, onLost: (() -> Void)?
    let song = LetterSound()
    /// 宽屏：左边被侧栏盖着多宽。架子摆在露着的那块正中
    var lead: CGFloat = 0 {
        didSet {
            if lead != oldValue {
                setNeedsLayout()
                map?.lead = lead
                spare?.lead = lead
            }
        }
    }
    private var field: CGRect { CGRect(x: lead, y: 0, width: max(1, bounds.width - lead), height: bounds.height) }
    private var wide: Bool { bounds.width > bounds.height }

    /// 点开那一刻就叫后台开始备
    static func begin(_ s: LetterStore, night: Bool, size: CGSize, at d: Date = Date()) -> Task<RackPreparation?, Error> {
        Task.detached(priority: .userInitiated) {
            try await RackPreparation.make(s, night: night, size: size, sky: Daylight(d.addingTimeInterval(-early), lastAir))
        }
    }
    init(_ s: LetterStore, _ j: Task<RackPreparation?, Error>, night n: Bool) {
        src = s
        job = j
        night = n
        super.init(frame: .zero)
        backgroundColor = n ? .black : UIColor(red: 0.93, green: 0.94, blue: 0.96, alpha: 1)
        clipsToBounds = true
        scn.antialiasingMode = .multisampling4X
        scn.rendersContinuously = false
        scn.preferredFramesPerSecond = 120
        scn.autoenablesDefaultLighting = false
        scn.alpha = 0
        scn.layer.contentsGravity = .resizeAspectFill
        addSubview(scn)
        let pan = UIPanGestureRecognizer(target: self, action: #selector(onPan(_:)))
        pan.maximumNumberOfTouches = 1
        pan.delegate = self
        addGestureRecognizer(pan)
        let tap = UITapGestureRecognizer(target: self, action: #selector(onTap(_:)))
        tap.delegate = self
        addGestureRecognizer(tap)
        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(onEdge(_:)))
        edgeG = edge
        edge.edges = .left
        addGestureRecognizer(edge)
        pan.require(toFail: edge)
        #if targetEnvironment(macCatalyst)
            wheel.allowedScrollTypesMask = .all
            wheel.maximumNumberOfTouches = 0
            wheel.addTarget(self, action: #selector(onWheel(_:)))
            wheel.delegate = self
            addGestureRecognizer(wheel)
            addGestureRecognizer(UIHoverGestureRecognizer(target: self, action: #selector(onHover(_:))))
        #endif
        buildBar()
    }
    required init?(coder: NSCoder) { fatalError() }
    private var edgeG = UIScreenEdgePanGestureRecognizer()
    private func paint() {
        backgroundColor = night ? .black : UIColor(red: 0.93, green: 0.94, blue: 0.96, alpha: 1)
        rack?.night = night
        tintBar()
        if held, let r = rack {
            r.shoot(dev, queue, size: shotSize)
            r.defocus(veilK)
        }
    }
    private var dots: CGFloat {
        let s = window?.screen.scale ?? UIScreen.main.scale
        guard wide else { return s }
        return min(s, sqrt(4_600_000 / max(1, scn.bounds.width * scn.bounds.height)))
    }  // 大窗口：总像素封个顶
    override func layoutSubviews() {
        super.layoutSubviews()
        let c = field.midX
        scn.frame = CGRect(x: 0, y: 0, width: 2 * c, height: bounds.height)
        if bounds.height > 10, bounds.width > 10 {
            let was = rack?.wide
            rack?.aspect = scn.bounds.width / scn.bounds.height
            if let r = rack, was != r.wide { rewall() }
            QualityTuner.apply(tune0.level, rack ?? dummy, scn, scale: dots)
        }
        placeBar()
        if let r = room {
            r.frame = bounds
            if r.field != field, !r.leaving {
                r.home = cardRect
                r.place(field)
            }
        }
        if was0 != bounds.size || was1 != lead {
            if was0 != .zero {
                refit(0.25)
                if rack != nil { run() }
            }
            was0 = bounds.size
            was1 = lead
        }
    }
    private var was0 = CGSize.zero, was1: CGFloat = 0, again: DispatchWorkItem?, readId = ""
    /// 窗口大小、侧栏、日夜变了，停稳之后：虚掉的那层重拍，正在读的信按新的宽窄重排（读到哪儿还在哪儿）
    private func refit(_ t: Double) {
        again?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let s = self else { return }
            s.again = nil
            if s.held, let r = s.rack {
                r.shoot(s.dev, s.queue, size: s.shotSize)
                r.defocus(s.veilK)
                s.run()
            }
            if s.reading { Task { await s.retype() } }
        }
        again = w
        DispatchQueue.main.asyncAfter(deadline: .now() + t, execute: w)
    }
    private func retype() async {
        let id = readId
        if room != nil ? room!.night != night || !wide : wide {
            if room?.leaving == true { return }
            paper?.removeFromSuperview()
            room?.removeFromSuperview()
            paper = nil
            room = nil
            read(id)
            return
        }  // 横竖、日夜换了：整屏重摆
        let z = sheetSize
        if let r = room { guard abs(r.paper.bounds.width - z.width) > 0.5 else { return } }
        guard let (st, im) = await sheet(id), id == readId, st.size == z, st.night == night else { return }
        let p = LetterPaperView(st, first: im)
        p.onTune = { [weak self] in self?.song.toggle() }
        p.song(on: song.playing && song.id == id)
        if let r = room, !r.leaving {
            r.swap(p)
        } else if let old = paper, old.isUserInteractionEnabled {
            insertSubview(p, belowSubview: old)
            paper = p
            old.onClose = nil
            p.onClose = { [weak self] in self?.shut() }
            p.take(old)
        }
    }
    private lazy var dummy = RackScene(dir: src.dir, cards: [])
    /// 横竖换了：墙换那一张
    private func rewall() {
        let w = rack.wide
        Task {
            let x = await Task.detached(priority: .userInitiated) { RackArt.wall(wide: w) }.value
            if rack.wide == w { rack.backdrop = x }
        }
    }
    override func willMove(toWindow w: UIWindow?) {
        super.willMove(toWindow: w)
        if w == nil {
            stop()
            song.stop()
            timer?.invalidate()
            timer = nil
        } else {
            tickClock()
        }
    }

    // MARK: 拿数、上货

    private var started = false, wantRead: String?
    /// 滑稳了叫这一声：备好的挂上去。留着没放掉的那页再进来，光从头滑一遍
    func go() {
        if started {
            if rack != nil {
                dawn()
                settle()
                if let i = wantRead {
                    wantRead = nil
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { self.show(i) }
                }
            }
            return
        }
        started = true
        Task { await start() }
    }
    /// 关了但先不放掉：手里的放回去，什么都停
    func rest() {
        stop()
        song.stop()
        paper?.removeFromSuperview()
        paper = nil
        room?.removeFromSuperview()
        room = nil
        if let m = map {
            map = nil
            m.isHidden = true
            spare = m
            mapK = 0
            mapRun = nil
            rack?.props.map.simdTransform = mapHome
            rack?.props.unfold(0)
            rack.map { $0.props.lift($0.props.map, false) }
            scn.isHidden = false
        }
        guard rack != nil else { return }
        if let e = env {
            e.node.removeFromParentNode()
            env = nil
            rack.props.envs.first?.isHidden = false
        }
        if let i = at {
            rack.nodes[i].isHidden = false
            sel = nil
            rack.carry(nil, 0)
            rack.place(i)
        }
        rack.unlay()
        rack.glow(0)
        rack.unveil()
        fresh()
        kRun = nil
        acts = []
        stage = .shut
        landing = nil
        mode = .none
        bar(false)
        dropGifts(false)
        wants = ""
    }
    /// 从聊天里那张卡进来：架子转到那张，抽出来，展开信纸
    func show(_ id: String) {
        guard rack != nil, scn.alpha > 0.5 else {
            wantRead = id
            return
        }
        guard !held, let i = rack.cards.firstIndex(where: { $0.id == id }) else { return }
        rack.angle = rack.rest - CGFloat(rack.slots[i].face) * rack.step
        goal = nil
        vel = 0
        pull(id)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) { [weak self] in if self?.sel == id { self?.read(id) } }
    }
    /// 报帧数用
    var perf: [String: Any]? {
        let g = meter.report
        guard g.count > 20 else { return nil }
        func r(_ x: Double) -> Double { (x * 10).rounded() / 10 }
        return [
            "n": g.count, "p50": r(g[g.count / 2]), "p95": r(g[g.count * 95 / 100]), "o25": g.filter { $0 > 25 }.count,
            "o34": g.filter { $0 > 34 }.count, "max": g.last!.rounded(), "w": Int(bounds.width), "quality": tune0.level,
        ]
    }

    private func start() async {
        let p: RackPreparation
        do {
            guard let x = try await job.value else {
                fail(RackText.current.unsupported)
                return
            }
            p = x
        } catch {
            if (error as? SignInRequired) != nil { onLost?() } else { fail(RackText.current.failed) }
            return
        }
        dev = p.dev
        queue = p.queue
        data = p.data
        waiting = data.arrived
        rack = p.rack
        thumbs = p.thumbs
        ready = p.envs
        land = p.land
        if rack.night != night { rack.night = night }
        // 备的时候是竖的、现在成了横的（窗口刚开时常这样）：墙换好了再露面
        if bounds.height > 10 {
            let was = rack.wide
            setNeedsLayout()
            layoutIfNeeded()
            let now = rack.wide
            if now != was { rack.backdrop = await Task.detached(priority: .userInitiated) { RackArt.wall(wide: now) }.value }
        }
        scn.scene = rack.scene
        scn.pointOfView = rack.cam
        warm()
    }
    private func fail(_ s: String) {
        toast.text = s
        toast.alpha = 1
        bringSubviewToFront(toast)
    }
    /// 亮出来以后：备地图、备信封、拿新单子、问天气
    private func settle() {
        Task {
            if let i = wantRead {
                wantRead = nil
                show(i)
            }
            prep()
            try? await Task.sleep(for: .milliseconds(500))
            if !held, spare == nil { lay() }
            SVGRaster.warm(self)
            await weather()
            await refresh()
        }
    }
    private var thumbs: [String: RackPreparation.Pair] = [:], fulls: [String: Letter] = [:]
    private func dress() { for (i, c) in rack.cards.enumerated() { if let t = thumbs[c.id] { rack.setArt(i, front: t.0, back: t.1) } } }

    /// 信箱那边变了（新到一封、别处拆了一封、路上那封到了）：手里没拿着东西的时候换上
    private var stale: LetterBox?, asking = false
    func refresh() async {
        guard !asking, rack != nil else { return }
        asking = true
        defer { asking = false }
        let d: LetterBox
        do { d = try await src.load() } catch {
            if error is SignInRequired { onLost?() }
            return
        }
        await src.fetch(d.files)
        let old = data.files.filter { !bare.contains($0) }
        guard d != data || !bare.isEmpty else { return }
        _ = old
        stale = d
        if !held { await adopt() }
    }
    private var bare = Set<String>()  // 头一回露面时图还没下来的那些卡
    private func adopt() async {
        guard let d = stale, rack != nil else { return }
        stale = nil
        let new = d.opened
        let q = queue!
        let dir = src.dir
        let was = Set(thumbs.keys)
        let need = new.filter { !was.contains($0.id) || bare.contains($0.id) || LetterStore.local(dir, $0.art) == nil }.map { RackCard($0) }
        for (k, v) in await RackPreparation.pairs(q, need, dir, w: 576) { thumbs[k] = v }
        guard !held else {
            stale = d
            return
        }
        let same = data.opened.map(\.id) == new.map(\.id)
        data = d
        let ids = d.arrived.map(\.id)
        waiting = waiting.filter { ids.contains($0.id) }
        for l in d.arrived where !waiting.contains(where: { $0.id == l.id }) { waiting.insert(l, at: 0) }
        if !same { rack.restock(new.map { RackCard($0) }) }
        dress()
        bare = []
        await props()
        ready = ready.filter { ids.contains($0.key) }
        prep()
        spare?.removeFromSuperview()
        spare = nil
        lay()
    }
    private func props() async {
        let d = data
        let w = waiting
        let dir = src.dir
        let lu = src.land
        let q = queue!
        let a = await Task.detached(priority: .userInitiated) { RackPreparation.shelf(q, d, w, dir, lu) }.value
        rack.props.set(d, a)
    }
    private var land: CGPath?, spare: FootprintMapView?, chart: MapRenderer?, laying = 0
    /// 地图那页在后台先备好，点的时候不用等
    private func lay() {
        guard rack != nil, let l = land, !data.foot.isEmpty, bounds.width > 10 else { return }
        laying += 1
        let me = laying
        let lf = rack.gobo?.leaf
        let d = data
        let v = dev!
        let q = queue!
        let n = night
        let dir = src.dir
        let z = window?.screen.scale ?? 3
        let c0 = chart
        Task {
            let r = await Task.detached(priority: .userInitiated) { () -> (MapRenderer, FootprintRoad)? in
                guard let c = c0 ?? MapRenderer(v, q, land: l, leaf: lf) else { return nil }
                return (c, FootprintRoad(d, dir: dir, night: n, chart: c, scale: z))
            }.value
            guard let r, me == laying, map == nil else { return }
            chart = r.0
            let m = FootprintMapView(r.1, chart: r.0)
            m.sky = rack.sky
            m.lead = lead
            m.frame = bounds
            m.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            m.isHidden = true
            m.isUserInteractionEnabled = false
            insertSubview(m, at: 0)
            m.layoutIfNeeded()
            spare = m
            if wantMap {
                wantMap = false
                openMap()
            }
        }
    }
    private var wantMap = false
    /// 信插里最前面两封的图先备好
    private var ready: [String: EnvelopeArt] = [:], making = Set<String>()
    private func prep() {
        for l in waiting.prefix(2) where ready[l.id] == nil && !making.contains(l.id) {
            making.insert(l.id)
            let dir = src.dir
            let q = queue!
            Task {
                let a = await Task.detached(priority: .userInitiated) { RackPreparation.envelope(q, l, dir) }.value
                ready[l.id] = a
                making.remove(l.id)
                if let f = after[l.id] {
                    after[l.id] = nil
                    f()
                }
            }
        }
    }
    private var after: [String: () -> Void] = [:]
    private func whole(_ id: String) async -> Letter? {
        if let f = fulls[id] { return f }
        let f = try? await src.full(id)
        if let f {
            fulls[id] = f
            await src.fetch([f.art, f.stamp].filter { !$0.isEmpty })
        }
        return f
    }
    private func sharp(_ id: String) {
        let q = queue!
        let d = src.dir
        Task {
            let f = await whole(id)
            if let f, sel == id { told(f) }
            guard let l = data.letters.first(where: { $0.id == id }) else { return }
            let c = RackCard(l, f)
            let w = wide ? 2048 : 1536
            let t = await Task.detached(priority: .userInitiated) { RackPreparation.both(q, c, d, w: w) }.value
            if sel == id, let t, let i = at { rack.setArt(i, front: t.0, back: t.1) }
        }
    }
    private var shotSize: CGSize {
        let k: CGFloat = wide ? min(1, 1100 / max(1, scn.bounds.width)) : 1
        return CGSize(width: max(200, scn.bounds.width * k), height: max(200, scn.bounds.height * k))
    }
    /// 亮出来之前先在看不见的时候把「手里拿着、后面虚掉」那一帧画一遍：着色器都编好，头一回才不顿
    private var once: FirstFrame?
    private func warm() {
        let show = {
            self.scn.delegate = self.meter
            UIView.animate(withDuration: 0.45) { self.scn.alpha = 1 }
            self.dawn()
            self.onReady?()
            self.settle()
        }
        guard !rack.cards.isEmpty else {
            show()
            return
        }
        let mp = rack.props.map
        let home = mp.simdTransform
        let hid = mp.isHidden
        if !hid {
            rack.props.lift(mp, true)
            rack.glow(0)
            rack.shoot(dev, queue, size: shotSize)
            mp.simdWorldPosition = rack.heldPose.p - SIMD3(0, 0.2, 2)
            rack.glow(1)
        }
        rack.carry(0, 1)
        rack.shoot(dev, queue, size: shotSize)
        rack.hold(0, 1, spin: 0.6)
        rack.defocus(0.7)
        var ghost: [EnvelopeNode] = []
        if let l = waiting.first, let a = ready[l.id] {
            for j in 0..<2 {
                let e = EnvelopeNode(l, a)
                e.node.simdPosition = rack.heldPose.p - SIMD3(0, 0.5, 0.3 + Float(j))
                e.node.eulerAngles.y = 2.6
                if j == 1 {
                    e.lid = 0.4
                    e.split = 1
                    e.burst()
                    e.fall = 0.5
                    e.node.opacity = 0.9
                }
                rack.scene.rootNode.addChildNode(e.node)
                ghost.append(e)
            }
        }
        scn.prepare([rack.scene.rootNode]) { _ in
            DispatchQueue.main.async {
                let o = FirstFrame { [weak self] in
                    guard let self else { return }
                    self.scn.delegate = nil
                    self.once = nil
                    ghost.forEach { $0.node.removeFromParentNode() }
                    mp.simdTransform = home
                    self.rack.props.lift(mp, false)
                    self.rack.glow(0)
                    self.rack.carry(nil, 0)
                    self.rack.unveil()
                    self.rack.place(0)
                    show()
                }
                self.once = o
                self.scn.delegate = o
                self.rack.hold(0, 1, spin: 0.61)
            }
        }
    }

    // MARK: 钟点和天气。半分钟对一次表，光影跟着挪；停着的时候一次只画一帧

    var clock: () -> Date = { Date() }  // 小样里能换成快放的一天
    private var timer: Timer?, arrive: CFTimeInterval?, ticks = 0
    static let early = 2400.0
    /// 上回问到的天气先用着；新的到了，两三秒里慢慢换过去
    nonisolated static var lastAir: Weather {
        let d = UserDefaults.standard
        guard Date().timeIntervalSince1970 - d.double(forKey: "PostcardsOutOfTime.weatherAt") < 3 * 3600,
            let a = d.array(forKey: "PostcardsOutOfTime.weather") as? [Double], a.count == 5
        else { return .clear }
        var x = Weather()
        x.cloud = a[0]
        x.rain = a[1]
        x.snow = a[2]
        x.fog = a[3]
        x.storm = a[4] > 0
        return x
    }
    private var air = RackPage.lastAir, turnSky: (from: Daylight, t0: CFTimeInterval)?
    func weather() async {
        guard let a = await src.air() else { return }
        let d = UserDefaults.standard
        d.set([a.cloud, a.rain, a.snow, a.fog, a.storm ? 1 : 0], forKey: "PostcardsOutOfTime.weather")
        d.set(Date().timeIntervalSince1970, forKey: "PostcardsOutOfTime.weatherAt")
        guard a != air, rack != nil else { return }
        air = a
        turnSky = (rack.sky, CACurrentMediaTime())
        run()
    }
    private func tickClock() {
        guard timer == nil else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.look() } }
        look()
    }
    private func look() {
        guard rack != nil, rack.gobo != nil else { return }
        rack.props.tick(data)
        if arrive == nil, turnSky == nil, !turning { light(Daylight(clock(), air)) }
        ticks += 1
        if ticks % 20 == 0 { Task { await weather() } }
        let due = data.away.contains { $0.state == "transit" && $0.arrive < Date().timeIntervalSince1970 * 1000 }
        if due || ticks % 6 == 0 { Task { await refresh() } }
    }
    private func light(_ k: Daylight) {
        rack.sky = k
        map?.sky = k
        spare?.sky = k
    }
    /// 刚进来：光从四十分钟前的地方慢慢走到这会儿
    private func dawn() {
        arrive = CACurrentMediaTime()
        run()
    }
    var lapse: ((CFTimeInterval) -> Date?)?  // 快放：给它走了几秒，它说是几点
    private var lapse0: CFTimeInterval?
    func play(_ f: @escaping (CFTimeInterval) -> Date?) {
        lapse = f
        lapse0 = nil
        run()
    }

    // MARK: 转

    private var vel: CGFloat = 0, goal: CGFloat?, a0: CGFloat = 0, sway: CGFloat = 0, swayV: CGFloat = 0, lastA: CGFloat = 0, lastV: CGFloat = 0,
        lastFace = 0, look0: CGFloat = 0, lookV: CGFloat = 0, lookGoal: CGFloat?
    private var perPt: CGFloat { rack.frontHeight / max(1, bounds.height) / (RackMetrics.tray + 0.1) }  // 手指走多远，眼前那面就走多远
    private var turning: Bool { mode != .none || goal != nil || kRun != nil || !acts.isEmpty || mapRun != nil }
    private func restNear(_ a: CGFloat) -> CGFloat { ((a - rack.rest) / rack.step).rounded() * rack.step + rack.rest }
    private let buzz = UIImpactFeedbackGenerator(style: .light), soft = UIImpactFeedbackGenerator(style: .soft)

    // MARK: 手里拿着的：一张明信片，或者一封没拆的信

    private(set) var sel: String?  // 手里那张明信片是哪封
    private var at: Int? { sel.flatMap { s in rack.cards.firstIndex { $0.id == s } } }
    private var waiting: [LetterSummary] = [], env: EnvelopeNode?, leaving: (EnvelopeNode, CFTimeInterval?)?
    private enum Stage { case shut, busy, peek }  // 信封：没拆、正在演、明信片露着一截等着拉
    private var stage = Stage.shut, rise0: CGFloat = 0
    private var held: Bool { sel != nil || env != nil || mapK > 0 }
    private var k: CGFloat = 0, kRun: (from: CGFloat, to: CGFloat, t0: CFTimeInterval?, dur: CFTimeInterval)?, veilMul: CGFloat = 1  // t0 等第一拍再定：万一卡了一下，动画也从头走
    private var spin: CGFloat = 0, spinV: CGFloat = 0, spinGoal: CGFloat?, spin0: CGFloat = 0, dy: CGFloat = 0, dyV: CGFloat = 0, dyFree = true
    private var landing: (simd_float4x4, CFTimeInterval?)?  // 刚从信封里抽出来的那张：从哪儿落到眼前
    private var veilK: CGFloat {
        mapK > 0 ? max(0, min(1, (mapK - 0.1) / 0.6)) : max(0, min(1, (k - 0.26) / 0.74)) * max(0.35, 1 - abs(dy) * 0.4) * veilMul
    }
    private func fresh() {
        k = 0
        veilMul = 1
        spin = 0
        spinV = 0
        spinGoal = nil
        dy = 0
        dyV = 0
        dyFree = true
    }

    func pull(_ id: String) {
        guard !held, let i = rack.cards.firstIndex(where: { $0.id == id }) else { return }
        goal = goal ?? restNear(rack.angle)
        fresh()
        sel = id
        rack.carry(i, 0)
        rack.shoot(dev, queue, size: shotSize)
        sharp(id)
        kRun = (0, 1, nil, 0.62)
        soft.impactOccurred(intensity: 0.7)
        run()
    }
    func takeMail() {
        guard !held, let l = waiting.first else { return }
        guard let a = ready[l.id] else {
            after[l.id] = { [weak self] in self?.takeMail() }
            prep()
            return
        }
        fresh()
        let e = EnvelopeNode(l, a)
        env = e
        stage = .shut
        rack.scene.rootNode.addChildNode(e.node)
        rack.props.envs.first?.isHidden = true
        rack.glow(0)
        rack.shoot(dev, queue, size: shotSize)
        seat(e, 0)
        kRun = (0, 1, nil, 0.66)
        soft.impactOccurred(intensity: 0.7)
        prep()
        run()
    }
    func putBack() {
        guard sel != nil || (env != nil && stage == .shut), kRun?.to != 0 else { return }
        kRun = (k, 0, nil, 0.60)
        dyFree = true
        spinGoal = (spin / (2 * .pi)).rounded() * 2 * .pi
        bar(false)
        dropGifts(false)
        song.stop()
        run()
    }
    func flip(_ dir: CGFloat = 1) {
        guard held, k > 0.9 else { return }
        let n = ((spinGoal ?? spin) / .pi).rounded() + dir
        spinGoal = n * .pi
        soft.impactOccurred(intensity: 0.5)
        run()
    }
    private var showsBack: Bool { Int(((spinGoal ?? spin) / .pi).rounded()) % 2 != 0 }

    /// 信封从信插到眼前的一路：先往上抽，再过来
    private func seat(_ e: EnvelopeNode, _ k: CGFloat, over: CGFloat = 0) {
        let m = rack.props.mail.simdWorldTransform
        let q0 = simd_quatf(m) * simd_quatf(angle: -0.07, axis: SIMD3(1, 0, 0))
        let s0 = Float(RackProps.ew / EnvelopeNode.W)
        let a = simd_make_float3(m * SIMD4(0, Float(0.06 + RackProps.eh / 2), 0.125, 1))
        let up = a + SIMD3<Float>(0, 0.62, 0.06)
        let b = rack.heldPose.p + SIMD3(0, Float(dy + over), 0)
        let L: CGFloat = 0.30
        let p: SIMD3<Float>
        let q: simd_quatf
        let s: Float
        if k <= L {
            let u = Float(max(0, k) / L)
            p = a + (up - a) * u
            q = q0
            s = s0
        } else {
            let u = Float((k - L) / (1 - L))
            let v = 1 - u
            let c = up + SIMD3<Float>(0, 0.5, 2.2)
            p = v * v * up + 2 * u * v * c + u * u * b
            q = simd_slerp(q0, simd_quatf(angle: 0, axis: SIMD3(0, 1, 0)), min(1, u * 1.2))
            s = s0 + (1 - s0) * u
        }
        var t = simd_float4x4(q * simd_quatf(angle: Float(spin), axis: SIMD3(0, 1, 0)))
        t.columns.0 *= s
        t.columns.1 *= s
        t.columns.2 *= s
        t.columns.3 = SIMD4(p.x, p.y, p.z, 1)
        e.node.simdTransform = t
    }
    /// 往上推：这封洗到最后面，下一封顶上来
    private func nextMail() {
        guard waiting.count > 1, let e = env, stage == .shut, leaving == nil else {
            dyFree = true
            run()
            return
        }
        let n = waiting[1]
        guard let a = ready[n.id] else {
            after[n.id] = { [weak self] in self?.nextMail() }
            waiting.count > 1 ? prep() : ()
            dyFree = true
            run()
            return
        }
        waiting.append(waiting.removeFirst())
        leaving = (e, nil)
        let x = EnvelopeNode(n, a)
        env = x
        rack.scene.rootNode.addChildNode(x.node)
        fresh()
        seat(x, 0)
        veilMul = 1
        kRun = (0, 1, nil, 0.62)
        stay = true
        bar(false)
        soft.impactOccurred(intensity: 0.6)
        prep()
        run()
    }
    private var stay = false  // 换信的时候后面一直虚着

    // MARK: 拆

    private var acts: [(at: Double, dur: Double, ease: (CGFloat) -> CGFloat, step: (CGFloat) -> Void, done: (() -> Void)?)] = [],
        act0: CFTimeInterval?
    private func play(_ a: [(Double, Double, (CGFloat) -> CGFloat, (CGFloat) -> Void, (() -> Void)?)]) {
        acts = a.map { (at: $0.0, dur: $0.1, ease: $0.2, step: $0.3, done: $0.4) }
        act0 = nil
        run()
    }
    private static let inOut: (CGFloat) -> CGFloat = { $0 * $0 * (3 - 2 * $0) }, out: (CGFloat) -> CGFloat = { 1 - pow(1 - $0, 3) },
        lin: (CGFloat) -> CGFloat = { $0 }
    private func crack() {
        guard let e = env, stage == .shut, k > 0.95 else { return }
        stage = .busy
        bar(false)
        let id = e.letter.id
        let job = Task { () -> Letter? in try? await src.open(id) }
        Task {
            let f = await job.value
            guard env === e else { return }
            if let f {
                fulls[id] = f
                opened(e, f)
            } else {
                say(RackText.current.cannotOpen)
                acts = []
                e.split = 0
                e.press = 0
                let l0 = e.lid
                play([(0, 0.4, Self.inOut, { e.lid = l0 * (1 - $0) }, { [weak self] in self?.stage = .shut })])
            }
        }
        play([
            (0, 0.14, Self.out, { e.press = $0 }, nil), (0.14, 0.10, Self.out, { e.press = 1 - $0 }, nil),
            (
                0.14, 0.01, Self.lin, { _ in },
                { [weak self] in
                    self?.song.crack(e.chop)
                    UIImpactFeedbackGenerator(style: .rigid).impactOccurred(intensity: 0.9)
                }
            ),
            (0.16, 0.16, Self.out, { e.split = $0 }, { e.burst() }), (0.56, 1.10, Self.inOut, { e.lid = $0 }, nil),
            (1.50, 0.95, Self.out, { e.rise = 0.24 * $0 }, { [weak self] in self?.peeked() }),
        ])
    }
    private var gotten = false
    /// 正文到手：明信片两面画好，架子在后头悄悄添上这张
    private func opened(_ e: EnvelopeNode, _ f: Letter) {
        gotten = false
        let q = queue!
        let d = src.dir
        Task {
            await src.fetch([f.art, f.stamp, f.env.custom].filter { !$0.isEmpty } + data.files)
            if let x = try? await src.load() { data = x }
            waiting.removeAll { $0.id == f.id }
            guard let l = data.letters.first(where: { $0.id == f.id }) else { return }
            let c = RackCard(l, f)
            let t = await Task.detached(priority: .userInitiated) { (RackPreparation.both(q, c, d, w: 1536), RackPreparation.both(q, c, d, w: 576)) }
                .value
            if let b = t.0 { e.setCard(front: b.0, back: b.1) }
            if let s = t.1 { thumbs[f.id] = s }
            big = t.0
            gotten = true
            if stage == .peek { shelve(f.id) }
        }
    }
    private weak var swap: EnvelopeNode?  // 信封里那张换成架上那张：同一帧换，不空一帧
    private var big: (MTLTexture, MTLTexture)?, shelved = false
    private func peeked() {
        stage = .peek
        if gotten, let e = env { shelve(e.letter.id) }
    }

    /// 趁还没拉的这会儿重摆架子（后面虚着，看不见动静），架子转到新卡那一面
    private func shelve(_ id: String) {
        guard !shelved else { return }
        shelved = true
        rack.restock(data.opened.map { RackCard($0) })
        dress()
        rack.night = night
        if let i = rack.cards.firstIndex(where: { $0.id == id }) {
            rack.angle = rack.rest - CGFloat(rack.slots[i].face) * rack.step
            goal = nil
            vel = 0
            rack.carry(i, 0)
            rack.nodes[i].isHidden = true
            if let b = big { rack.setArt(i, front: b.0, back: b.1) }
        }
        rack.glow(1)
        Task {
            await props()
            rack.props.mail.isHidden = waiting.isEmpty
            rack.shoot(dev, queue, size: shotSize)
            rack.defocus(1)
            prep()
            spare?.removeFromSuperview()
            spare = nil
            for m in fulls[id]?.enclosures ?? [] { if let a = m.svg, !a.isEmpty { _ = await SVGRaster.image(a, in: self) } }
        }
    }
    /// 抽出来：明信片往上走，信封往下落，明信片再落到眼前
    private func draw() {
        guard let e = env, stage == .peek else { return }
        guard shelved, let i = rack.cards.firstIndex(where: { $0.id == e.letter.id }) else { return }
        stage = .busy
        let r0 = e.rise
        soft.impactOccurred(intensity: 0.8)
        play([
            (
                0, 0.50, Self.out, { e.rise = r0 + (0.74 - r0) * $0 },
                { [weak self] in
                    guard let s = self else { return }
                    s.landing = (e.card.simdWorldTransform, nil)
                    s.swap = e
                    s.sel = e.letter.id
                    s.k = 1
                    s.spin = 0
                    s.spinGoal = nil
                    s.kRun = nil
                    s.rack.carry(i, 1)
                    if let f = s.fulls[e.letter.id] { s.told(f, fall: true) }
                }
            ),
            (
                0.44, 0.80, Self.lin, { e.fall = $0 },
                { [weak self] in
                    e.node.removeFromParentNode()
                    self?.env = nil
                    self?.stage = .shut
                    self?.shelved = false
                    self?.big = nil
                    self?.bar(true)
                }
            ),
        ])
    }

    // MARK: 地图

    private var mapK: CGFloat = 0, mapRun: (from: CGFloat, to: CGFloat, t0: CFTimeInterval?)?, mapHome = matrix_identity_float4x4,
        map: FootprintMapView?
    /// 折着的地图拿到眼前以后在屏上的那块
    private var leafRect: CGRect {
        let H = bounds.height
        let h = wide ? H * 0.78 : bounds.width * 2 / 3
        let up: CGFloat = wide ? 0 : 0.06 * H / rack.heldHeight
        return CGRect(x: field.midX - h * 0.75, y: H / 2 - up - h / 2, width: h * 1.5, height: h)
    }
    private var leafScale: Float {
        wide ? Float(rack.heldHeight * 0.78 / RackProps.ph) : Float(rack.heldHeight * rack.aspect) / Float(RackProps.pw * 3)
    }
    func openMap() {
        guard !held else { return }
        guard let m = spare else {
            wantMap = true
            lay()
            return
        }
        let n = rack.props.map
        mapHome = n.simdTransform
        rack.props.lift(n, true)
        rack.shoot(dev, queue, size: shotSize)
        rack.glow(0)
        fresh()
        mapK = 0.001
        mapRun = (0, 1, nil)
        soft.impactOccurred(intensity: 0.7)
        spare = nil
        map = m
        m.isUserInteractionEnabled = false
        m.onRead = { [weak self] id, r in self?.read(id, from: r) }
        m.onRest = { [weak self] id in self?.warmSheet(id) }
        m.yield(to: edgeG)
        run()
    }
    func closeMap() {
        guard let m = map, mapRun == nil, mapK == 1 else { return }
        m.isUserInteractionEnabled = false
        scn.isHidden = false
        m.leave(leafRect) { [weak self] in
            guard let s = self else { return }
            m.isHidden = true
            s.sendSubviewToBack(m)
            s.map = nil
            s.spare = m
            s.mapRun = (1, 0, nil)
            s.run()
        }
    }
    private func layMap() {
        let n = rack.props.map
        let e = mapK * mapK * (3 - 2 * mapK)
        let t = Float(e)
        let s: Float = 1 + (leafScale - 1) * t
        let home = n.parent!.simdConvertTransform(mapHome, to: nil)
        let a = simd_make_float3(home.columns.3)
        let b = rack.heldPose.p + SIMD3(0, Float((wide ? 0 : 0.06) - rack.heldUp) - Float(RackProps.ph) / 2 * s, 0)
        let c = (a + b) / 2 + SIMD3<Float>(0, 0.9, 1.6)
        let v = 1 - t
        let p = v * v * a + 2 * t * v * c + t * t * b
        let q = simd_slerp(simd_quatf(home), simd_quatf(angle: 0, axis: SIMD3(0, 1, 0)), t)
        var x = simd_float4x4(q)
        x.columns.0 *= s
        x.columns.1 *= s
        x.columns.2 *= s
        x.columns.3 = SIMD4(p.x, p.y, p.z, 1)
        n.simdWorldTransform = x
        rack.props.unfold(max(0, min(1, (e - 0.35) / 0.6)))
    }

    // MARK: 信纸

    private var paper: LetterPaperView?, sheets: [(TypesetLetter, UIImage)] = [], drawing: [String: Task<(TypesetLetter, UIImage)?, Never>] = [:],
        wants = ""
    /// 信纸在后台排好、头一屏画好。拿起一张明信片、或者地图上停在一处，就先备下；留最近三封
    private var sheetSize: CGSize { wide ? WindowReadingView.paper(field) : bounds.size }
    private func sheet(_ id: String) async -> (TypesetLetter, UIImage)? {
        if let k = sheets.firstIndex(where: { $0.0.id == id && $0.0.night == night && $0.0.size == sheetSize }) { return sheets[k] }
        if let t = drawing[id] { return await t.value }
        let t = Task { () -> (TypesetLetter, UIImage)? in
            guard let f = await whole(id) else { return nil }
            let g = await gifts(f)
            let n = night
            let z = sheetSize
            let w = wide
            let a = safeAreaInsets
            let sc = window?.screen.scale ?? 3
            let r = await Task.detached(priority: .userInitiated) { () -> (TypesetLetter, UIImage) in
                let s = TypesetLetter(f, night: n, size: z, top: w ? 22 : max(a.top, 44), bottom: w ? 0 : a.bottom, scale: sc, gifts: g)
                let im = s.draw(0)
                return (s, im.preparingForDisplay() ?? im)
            }.value
            sheets.removeAll { $0.0.id == id }
            sheets.append(r)
            if sheets.count > 3 { sheets.removeFirst() }
            return r
        }
        drawing[id] = t
        let r = await t.value
        drawing[id] = nil
        return r
    }
    private func warmSheet(_ id: String) { Task { _ = await sheet(id) } }
    private var room: WindowReadingView?
    var reading: Bool { paper != nil || room != nil }
    func read(_ id: String, from r0: CGRect? = nil) {
        guard !reading, wants.isEmpty else { return }
        wants = id
        Task {
            let got = await sheet(id)
            wants = ""
            guard let (st, im) = got, let f = fulls[id] else {
                say(RackText.current.cannotRead)
                return
            }
            guard !reading else { return }
            readId = id
            let from = r0 ?? cardRect
            if wide {
                await openRoom(f, st, im, from)
            } else {
                let p = LetterPaperView(st, first: im)
                addSubview(p)
                paper = p
                p.song(on: song.playing && song.id == id)
                p.onTune = { [weak self] in self?.song.toggle() }
                p.onClose = { [weak self] in self?.shut() }
                p.unfold(from: from)
            }
            await song.ready(src.file(f.song), id: f.id)
            if reading { song.start() }
            paper?.song(on: song.playing)
            room?.paper.song(on: song.playing)
        }
    }
    private func shut() {
        paper = nil
        room = nil
        if sel == nil { song.stop() }
    }
    /// 宽屏：窗边读信
    private func openRoom(_ f: Letter, _ st: TypesetLetter, _ im: UIImage, _ from: CGRect) async {
        let d = src.dir
        let l = data.letters.first { $0.id == f.id }
        let c = l.map { RackCard($0, f) }
        let a = await Task.detached(priority: .userInitiated) { () -> (UIImage?, UIImage?) in
            let art = (LetterStore.local(d, f.art) ?? LetterStore.local(d, l?.art)).flatMap { RackArt.load($0, max: 1800) }
            let bk = c.map { RackArt.back($0, stamp: LetterStore.local(d, $0.stamp), w: 900) }
            return (art.map { UIImage(cgImage: $0).preparingForDisplay() ?? UIImage(cgImage: $0) }, bk.map { UIImage(cgImage: $0) })
        }.value
        guard !reading else { return }
        let v = WindowReadingView(
            field: field, sheet: st, first: im, art: a.0, back: a.1, time: f.time.components(separatedBy: " · ").first ?? "", night: night)
        v.frame = bounds
        addSubview(v)
        room = v
        v.paper.onTune = { [weak self] in self?.song.toggle() }
        v.paper.song(on: song.playing && song.id == f.id)
        v.onBlank = { [weak self] in self?.leaveRoom() }
        if let i = at {
            rack.nodes[i].isHidden = true
            rack.lay(.zero, 0, 0)
            run()
        }
        v.enter(from: from) {}
        fade([more, tune] + drops, 0)
    }
    private func leaveRoom() {
        guard let v = room, !v.leaving else { return }
        if let i = at { rack.nodes[i].isHidden = false }
        v.leave { [weak self] in
            v.removeFromSuperview()
            self?.shut()
            if let s = self, s.sel != nil {
                s.bar(true)
                s.fade(s.drops, 1)
            }
        }
    }
    override func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool { !(g === edgeG && paper != nil) }
    /// 手里那张在屏上的框
    private var cardRect: CGRect {
        guard rack != nil else { return field.insetBy(dx: field.width * 0.2, dy: field.height * 0.3) }
        let u = bounds.height / rack.heldHeight
        let w = RackMetrics.cw * u
        let h = RackMetrics.ch * u
        return CGRect(x: field.midX - w / 2, y: bounds.height / 2 - rack.heldUp * u - h / 2, width: w, height: h)
    }
    private func gifts(_ f: Letter) async -> [(UIImage?, EnclosedItem)] {
        var o: [(UIImage?, EnclosedItem)] = []
        for m in f.enclosures {
            var im: UIImage?
            if let a = m.svg, !a.isEmpty {
                im = await SVGRaster.image(a, in: self)
            } else if let p = m.image, let u = await src.file(p) {
                im = UIImage(contentsOfFile: u.path)
            }
            o.append((im, EnclosedItem(name: m.name, note: m.note)))
        }
        return o
    }

    // MARK: 手里那张底下的几样：展开信纸、随信的歌、随信的东西

    private let more = UIButton(type: .custom), tune = UIButton(type: .custom), under = UIView(), note = UILabel(), toast = UILabel()
    private var drops: [UIControl] = [], dropNote = UILabel()
    private var ink: UIColor { night ? UIColor(white: 1, alpha: 0.92) : UIColor(red: 0.15, green: 0.16, blue: 0.19, alpha: 1) }
    private var goldC: UIColor {
        night ? UIColor(red: 0.86, green: 0.74, blue: 0.53, alpha: 1) : UIColor(red: 0.72, green: 0.57, blue: 0.33, alpha: 1)
    }
    private var cardBottom: CGFloat {
        guard rack != nil else { return bounds.midY }
        return cardRect.maxY
    }
    private func buildBar() {
        for v in [more, tune, note, toast, dropNote] as [UIView] {
            v.alpha = 0
            addSubview(v)
        }
        more.addSubview(under)
        under.isUserInteractionEnabled = false
        for l in [note, toast, dropNote] {
            l.textAlignment = .center
            l.numberOfLines = 0
        }
        more.addAction(
            UIAction { [weak self] _ in
                guard let s = self, let i = s.sel else { return }
                s.read(i)
            }, for: .touchUpInside)
        tune.addAction(UIAction { [weak self] _ in self?.song.toggle() }, for: .touchUpInside)
        song.onState = { [weak self] on in
            guard let s = self else { return }
            s.tintBar()
            s.paper?.song(on: on)
            s.room?.paper.song(on: on)
        }
        tintBar()
    }
    private func tintBar() {
        more.setAttributedTitle(
            NSAttributedString(string: RackText.current.unfold, attributes: [.font: letterFont(15), .foregroundColor: ink, .kern: 2.5]), for: .normal)
        under.backgroundColor = goldC
        if let s = sel, let f = fulls[s], !f.song.isEmpty {
            let t = NSMutableAttributedString(
                string: song.playing ? "♪  " : "▷  ", attributes: [.font: UIFont.systemFont(ofSize: 10), .foregroundColor: goldC])
            t.append(NSAttributedString(string: f.songTitle, attributes: [.font: letterFont(12), .foregroundColor: ink.withAlphaComponent(0.62)]))
            tune.setAttributedTitle(t, for: .normal)
            tune.titleLabel?.lineBreakMode = .byTruncatingTail
        }
        note.textColor = ink.withAlphaComponent(0.62)
        note.font = letterFont(12.5)
        toast.textColor = ink
        toast.font = letterFont(13)
        dropNote.textColor = ink.withAlphaComponent(0.62)
        dropNote.font = letterFont(12)
        for d in drops { for case let l as UILabel in d.subviews { l.textColor = ink.withAlphaComponent(0.7) } }
        placeBar()
    }
    private func placeBar() {
        let y = cardBottom + 26
        let W = min(field.width, 460)
        let X = field.midX - W / 2
        more.sizeToFit()
        more.frame = CGRect(x: X + (W - more.bounds.width - 24) / 2, y: y, width: more.bounds.width + 24, height: 40)
        under.frame = CGRect(x: 12, y: 33, width: more.bounds.width - 26, height: 0.75)
        tune.frame = CGRect(x: X + 36, y: y + 46, width: W - 72, height: 34)
        note.frame = CGRect(x: X + 30, y: y - 2, width: W - 60, height: 24)
        toast.frame =
            rack == nil
            ? CGRect(x: X + 40, y: bounds.midY - 20, width: W - 80, height: 40)
            : CGRect(x: X + 40, y: bounds.height - safeAreaInsets.bottom - 70, width: W - 80, height: 40)
    }
    private func bar(_ on: Bool) {
        let c = on && sel != nil && env == nil && landing == nil
        let e = on && env != nil && stage == .shut
        if e, let l = env?.letter {
            note.text = RackText.current.envelopeLine(
                monthDay(l.sent), monthDay(l.sent) == monthDay(l.arrive) ? hourMinute(l.arrive) : arrivalTime(l.arrive))
        }
        UIView.animate(withDuration: on ? 0.35 : 0.15, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction]) {
            self.more.alpha = c ? 1 : 0
            self.tune.alpha = c && !(self.sel.flatMap { self.fulls[$0]?.song } ?? "").isEmpty ? 1 : 0
            self.note.alpha = e ? 1 : 0
        }
    }
    /// 整封到手：歌备好，随信的东西落下来
    private func told(_ f: Letter, fall: Bool = false) {
        tintBar()
        if k > 0.9 { bar(true) }
        Task {
            await song.ready(src.file(f.song), id: f.id)
            tintBar()
            let g = await gifts(f)
            guard sel == f.id else { return }
            show(g, fall)
            try? await Task.sleep(for: .milliseconds(fall ? 1300 : 350))
            if sel == f.id { warmSheet(f.id) }
        }
    }
    private func show(_ g: [(UIImage?, EnclosedItem)], _ fall: Bool) {
        dropGifts(false)
        guard !g.isEmpty else { return }
        let w: CGFloat = 92
        let side = wide && bounds.height - cardBottom < 250
        let x0 = side ? cardRect.maxX + 22 : field.midX - CGFloat(g.count) * w / 2
        let y = side ? cardRect.midY - 50 : cardBottom + 128
        for (i, (im, x)) in g.enumerated() {
            let c = UIControl(frame: CGRect(x: x0 + CGFloat(i) * w, y: y, width: w, height: 106))
            let v = UIImageView(image: im)
            let l = UILabel(frame: CGRect(x: 0, y: 86, width: w, height: 18))
            v.contentMode = .scaleAspectFit
            v.frame = CGRect(x: 8, y: 0, width: w - 16, height: 80)
            v.layer.shadowOpacity = night ? 0 : 0.22
            v.layer.shadowRadius = 7
            v.layer.shadowOffset = CGSize(width: 0, height: 7)
            l.text = x.name
            l.font = letterFont(11.5)
            l.textColor = ink.withAlphaComponent(0.7)
            l.textAlignment = .center
            l.adjustsFontSizeToFitWidth = true
            l.minimumScaleFactor = 0.7
            for q in [v, l] {
                q.isUserInteractionEnabled = false
                c.addSubview(q)
            }
            insertSubview(c, belowSubview: more)
            drops.append(c)
            c.addAction(
                UIAction { [weak self] _ in
                    guard let s = self else { return }
                    let same = s.dropNote.text == x.note && s.dropNote.alpha > 0.5
                    s.dropNote.text = x.note
                    s.dropNote.frame =
                        side
                        ? CGRect(x: x0, y: y + 110, width: 220, height: 64)
                        : CGRect(x: s.field.midX - 180, y: y + 112, width: 360, height: 54).intersection(s.field.insetBy(dx: 30, dy: 0))
                    UIView.animate(withDuration: 0.25) { s.dropNote.alpha = same ? 0 : 1 }
                }, for: .touchUpInside)
            let r: CGFloat = i % 2 == 0 ? -0.05 : 0.05
            v.transform = CGAffineTransform(rotationAngle: r)
            c.alpha = 0
            if fall { c.transform = CGAffineTransform(translationX: 0, y: -150).rotated(by: r * -5) }
            UIView.animate(
                withDuration: fall ? 0.8 : 0.3, delay: (fall ? 0.55 : 0.1) + 0.12 * Double(i), usingSpringWithDamping: fall ? 0.62 : 1,
                initialSpringVelocity: 0, options: [.allowUserInteraction]
            ) {
                c.alpha = 1
                c.transform = .identity
            }
        }
    }
    private func fade(_ v: [UIView], _ a: CGFloat) {
        UIView.animate(withDuration: 0.2) {
            v.forEach { $0.alpha = a }
            if a == 0 { self.dropNote.alpha = 0 }
        }
    }
    private func dropGifts(_ _: Bool) {
        let d = drops
        drops = []
        UIView.animate(withDuration: 0.15) {
            d.forEach { $0.alpha = 0 }
            self.dropNote.alpha = 0
        } completion: { _ in
            d.forEach { $0.removeFromSuperview() }
        }
    }
    private func say(_ s: String) {
        toast.text = s
        bringSubviewToFront(toast)
        UIView.animate(withDuration: 0.25) { self.toast.alpha = 1 }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.4) { UIView.animate(withDuration: 0.3) { self.toast.alpha = 0 } }
    }

    // MARK: 手

    private enum Mode { case none, turn, look, spin, drag, tug }
    private var mode = Mode.none
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive t: UITouch) -> Bool {
        if rack == nil, g is UITapGestureRecognizer { return toast.alpha > 0.5 }
        return map == nil && !reading && rack != nil && !(t.view is UIControl)
    }
    @objc private func onEdge(_ g: UIScreenEdgePanGestureRecognizer) {
        guard g.state == .ended, rack != nil, g.translation(in: self).x > 70 || g.velocity(in: self).x > 500 else { return }
        if paper == nil, !back() { onExit?() }
    }
    /// 退一层：信纸 → 地图 → 手里那样。都没有回 false
    @discardableResult func back() -> Bool {
        if let p = paper {
            p.close()
            return true
        }
        if room != nil {
            leaveRoom()
            return true
        }
        if map != nil {
            closeMap()
            return true
        }
        if mapK > 0 { return true }
        if sel != nil || (env != nil && stage == .shut) {
            putBack()
            return true
        }
        return env != nil
    }
    /// 键盘：← → 转架子 / 翻面 / 换地方，空格回车拿起、拆、展开，↑ ↓ 换信
    func key(_ k: String) {
        guard rack != nil else { return }
        if let m = map, !reading {
            m.key(k)
            return
        }
        if let p = room?.paper {
            p.key(k)
            return
        }
        switch k {
        case "left", "right":
            let d: CGFloat = k == "left" ? 1 : -1
            if held {
                flip(-d)
            } else {
                goal = restNear((goal ?? rack.angle) + d * rack.step)
                run()
            }
        case "up": if env != nil, stage == .shut { nextMail() } else if stage == .peek { draw() }
        case "down": _ = back()
        case "space", "return":
            if let i = sel {
                read(i)
            } else if env != nil {
                if stage == .peek { draw() } else if showsBack { crack() } else { flip(1) }
            } else if let i = rack.cards.indices.max(by: {
                rack.facing($0, rack.angle) - CGFloat($0) * 0.001 < rack.facing($1, rack.angle) - CGFloat($1) * 0.001
            }) {
                pull(rack.cards[i].id)
            }
        default: break
        }
    }
    #if targetEnvironment(macCatalyst)
        private let wheel = UIPanGestureRecognizer()
        private var wheelAxis = 0, wheelDone = false, hot: Int?, hots: [Int: (CGFloat, CGFloat)] = [:], hoverAt = 0.0
        /// 两指 / 滚轮：上下转架子（地图上是拉近推远），往右划退一层
        @objc private func onWheel(_ g: UIPanGestureRecognizer) {
            let t = g.translation(in: self)
            let v = g.velocity(in: self)
            guard rack != nil else { return }
            switch g.state {
            case .began:
                wheelAxis = 0
                wheelDone = false
                a0 = rack.angle
            case .changed:
                if wheelAxis == 0 {
                    let d = hypot(t.x, t.y)
                    guard d > 6 else { return }
                    wheelAxis = abs(t.x) > abs(t.y) * 1.25 ? 1 : 2
                    if wheelAxis == 2, !held {
                        goal = nil
                        vel = 0
                        mode = .turn
                    }
                }
                if wheelAxis == 1 {
                    if !wheelDone, t.x > 64 {
                        wheelDone = true
                        if !back() { onExit?() }
                    }
                } else if let m = map, !reading {
                    m.zoom(by: exp(-t.y * 0.0045), at: g.location(in: self))
                    g.setTranslation(.zero, in: self)
                } else if mode == .turn {
                    rack.angle = a0 - t.y * perPt * 1.7
                    run()
                }
            default:
                if mode == .turn {
                    mode = .none
                    let a = rack.angle
                    let d = a - a0
                    vel = max(-12, min(12, -v.y * perPt * 1.4))
                    goal =
                        abs(d) > 0.10
                        ? restNear(restNear(a0) + (d > 0 ? 1 : -1) * max(1, (abs(d + vel * 0.2) / rack.step).rounded()) * rack.step) : restNear(a)
                    run()
                }
            }
        }
        /// 鼠标底下那张往上抬一点
        @objc private func onHover(_ g: UIHoverGestureRecognizer) {
            guard rack != nil, !held, mode == .none else {
                setHot(nil)
                return
            }
            if g.state == .ended || g.state == .cancelled {
                setHot(nil)
                return
            }
            let now = CACurrentMediaTime()
            guard now - hoverAt > 0.03 else { return }
            hoverAt = now
            let n = scn.hitTest(g.location(in: scn), options: [.searchMode: SCNHitTestSearchMode.closest.rawValue, .ignoreHiddenNodes: true]).first?
                .node.name
            setHot(n.flatMap { $0.hasPrefix("c") ? Int($0.dropFirst()) : nil }.flatMap { rack.facing($0, rack.angle) > 0.45 ? $0 : nil })
        }
        private func setHot(_ i: Int?) {
            guard i != hot else { return }
            hot = i
            if let i, hots[i] == nil { hots[i] = (0, 0) }
            run()
        }
    #endif
    @objc private func onPan(_ g: UIPanGestureRecognizer) {
        let t = g.translation(in: self)
        let v = g.velocity(in: self)
        switch g.state {
        case .began:
            let side = abs(v.x) > abs(v.y)
            if !held || kRun?.to == 0 {
                if !side && rack.spare > 0 {
                    mode = .look
                    look0 = rack.look
                    lookGoal = nil
                } else {
                    mode = .turn
                    goal = nil
                    a0 = rack.angle
                    vel = 0
                }
            }  // 手里那张还在往回落也能接着转
            else if env != nil, stage == .peek {
                mode = .tug
                rise0 = env!.rise
            } else if k > 0.9, kRun?.to != 0, stage != .busy, landing == nil, mapK == 0 {
                mode = side ? .spin : .drag
                spin0 = spin
                if side {
                    spinGoal = nil
                } else {
                    dyFree = false
                    bar(false)
                    fade(drops, 0)
                }
            } else {
                mode = .none
            }
            g.setTranslation(.zero, in: self)
        case .changed:
            switch mode {
            case .turn: rack.angle = a0 + t.x * perPt
            case .look: rack.look = max(-0.06, min(1.06, look0 + t.y / bounds.height * rack.heldHeight * 3.2 / max(0.1, rack.spare)))
            case .spin: spin = spin0 + t.x / (cardRect.width * 0.70) * .pi
            case .drag:
                let u = t.y / bounds.height * rack.heldHeight
                dy = u > 0 || env != nil ? -u : -u * 0.25
            case .tug:
                let u = max(0, -t.y / bounds.height * rack.heldHeight / EnvelopeNode.H)
                env?.rise = rise0 + u * (1 - min(0.35, u / 2.6))
            case .none: break
            }
            run()
        case .ended, .cancelled, .failed:
            switch mode {
            case .turn:
                vel = max(-16, min(16, v.x * perPt))
                goal = restNear(rack.angle + vel * 0.26)
            case .look:
                lookV = 0
                lookGoal = max(0, min(1, rack.look + v.y * 0.0006))
            case .spin:
                spinV = max(-14, min(14, v.x / (cardRect.width * 0.70) * .pi))
                let want = ((spin + spinV * 0.16) / .pi).rounded()
                let was = (spin0 / .pi).rounded()
                spinGoal = max(was - 1, min(was + 1, want)) * .pi
            case .drag:
                dyV = 0
                if t.y > 80 || v.y > 620 {
                    putBack()
                } else if env != nil, t.y < -70 || v.y < -560 {
                    nextMail()
                } else {
                    dyFree = true
                    bar(true)
                    fade(drops, 1)
                }
            case .tug:
                if -t.y > 46 || v.y < -420 {
                    draw()
                } else if let e = env {
                    let r = e.rise
                    play([(0, 0.3, Self.out, { e.rise = r + (0.24 - r) * $0 }, nil)])
                }
            case .none: break
            }
            mode = .none
            run()
        default: break
        }
    }
    @objc private func onTap(_ g: UITapGestureRecognizer) {
        if rack == nil {
            toast.alpha = 0
            onLost?()
            return
        }
        let p = g.location(in: scn)
        let names = scn.hitTest(p, options: [.searchMode: SCNHitTestSearchMode.all.rawValue, .ignoreHiddenNodes: true]).compactMap { $0.node.name }
        if mapK > 0 { return }
        if env != nil {
            let on = names.contains { $0 == "env" || $0 == "seal" || $0 == "pc" }
            switch stage {
            case .peek: if on { draw() }
            case .busy: break
            case .shut: if !on { putBack() } else if showsBack { crack() } else { flip(p.x < field.midX ? -1 : 1) }
            }
            return
        }
        if let i = at {
            if landing != nil { return }
            if names.contains("c\(i)") { flip(p.x < field.midX ? -1 : 1) } else { putBack() }
            return
        }
        for n in names {
            if n == "mail" {
                takeMail()
                return
            }
            if n == "map" {
                openMap()
                return
            }
            if n == "sign" { return }
            guard n.hasPrefix("c"), let i = Int(n.dropFirst()) else { continue }
            let a = goal ?? rack.angle
            if rack.facing(i, a) > 0.45 {
                pull(rack.cards[i].id)
            } else if rack.facing(i, a) > -0.3 {
                let f = CGFloat(rack.slots[i].face) * rack.step + a
                goal = restNear(a - atan2(sin(f), cos(f)))
                run()
            } else {
                continue
            }
            return
        }
    }

    // MARK: 动

    private var link: CADisplayLink?, last: CFTimeInterval = 0

    private func run() {
        guard link == nil, window != nil, rack != nil else { return }
        let l = CADisplayLink(target: PageTicker(self), selector: #selector(PageTicker.tick))
        l.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        l.add(to: .main, forMode: .common)
        link = l
        last = CACurrentMediaTime()
        lastA = rack.angle
        lastV = 0
        meter.go()
    }
    func stop() {
        link?.invalidate()
        link = nil
        meter.rest()
    }
    /// 有阻尼的弹簧走一步（细分着走，掉帧也不飞）
    private func spring(_ x: inout CGFloat, _ v: inout CGFloat, to g: CGFloat, w: CGFloat, z: CGFloat, dt: CGFloat) -> Bool {
        let n = max(1, Int((dt / 0.004).rounded(.up)))
        let h = dt / CGFloat(n)
        for _ in 0..<n {
            v += (-w * w * (x - g) - 2 * z * w * v) * h
            x += v * h
        }
        if abs(x - g) < 0.0006, abs(v) < 0.004 {
            x = g
            v = 0
            return true
        }
        return false
    }
    fileprivate func tick() {
        let now = CACurrentMediaTime()
        let dt = CGFloat(min(0.04, max(0.001, now - last)))
        last = now
        var busy = mode != .none
        if let t = arrive {
            let u = min(1, (now - t) / 2.6)
            let e = 1 - pow(1 - u, 3)
            if u >= 1 { arrive = nil }
            light(Daylight(clock().addingTimeInterval(-Self.early * (1 - e)), air))
            busy = true
        } else if let (a, t) = turnSky {
            let u = min(1, (now - t) / 2.2)
            let b = Daylight(clock(), air)
            light(u >= 1 ? b : Daylight.mix(a, b, u * u * (3 - 2 * u)))
            if u >= 1 { turnSky = nil }
            busy = true
        } else if let f = lapse {
            if lapse0 == nil { lapse0 = now }
            if let d = f(now - lapse0!) {
                light(Daylight(d, air))
                busy = true
            } else {
                lapse = nil
            }
        }
        SCNTransaction.begin()
        SCNTransaction.disableActions = true
        defer {
            SCNTransaction.commit()
            if !busy { stop() }
        }
        // 架子
        if let g = goal {
            var a = rack.angle
            if spring(&a, &vel, to: g, w: 5.2, z: 0.82, dt: dt) { goal = nil } else { busy = true }
            rack.angle = a
        }
        if let g = lookGoal {
            var a = rack.look
            if spring(&a, &lookV, to: g, w: 9, z: 0.95, dt: dt) { lookGoal = nil } else { busy = true }
            rack.look = a
        }
        let v = (rack.angle - lastA) / dt
        let acc = max(-60, min(60, (v - lastV) / dt))
        lastA = rack.angle
        lastV = v
        swayV += acc * 0.012 * dt * 14
        if !spring(&sway, &swayV, to: 0, w: 15, z: 0.3, dt: dt) { busy = true }
        sway = max(-0.022, min(0.022, sway))
        rack.sway = sway
        let face = Int(((rack.angle - rack.rest) / rack.step).rounded())
        if face != lastFace {
            lastFace = face
            if !held { buzz.impactOccurred(intensity: 0.55) }
        }
        #if targetEnvironment(macCatalyst)
            for (i, q) in hots {
                var x = q.0
                var v = q.1
                let on = i == hot
                if spring(&x, &v, to: on ? 1 : 0, w: 17, z: 0.82, dt: dt) {
                    if !on {
                        hots[i] = nil
                        rack.peek[i] = nil
                        continue
                    }
                } else {
                    busy = true
                }
                hots[i] = (x, v)
                rack.peek[i] = x * 0.085
            }
        #endif
        let late = meter.take()
        for g in late {
            if tune0.note(g, want: 1.0 / Double(max(60, (window?.screen.maximumFramesPerSecond ?? 60)))) {
                QualityTuner.apply(tune0.level, rack, scn, scale: dots)
            }
        }
        let mine = at
        for i in rack.nodes.indices where i != mine { rack.place(i) }
        // 一段一段排好的（拆信）
        if !acts.isEmpty {
            if act0 == nil { act0 = now - 0.008 }
            let t = now - act0!
            var keep: [(at: Double, dur: Double, ease: (CGFloat) -> CGFloat, step: (CGFloat) -> Void, done: (() -> Void)?)] = []
            var fin: [() -> Void] = []
            for a in acts {
                if t < a.at {
                    keep.append(a)
                    continue
                }
                let e = min(1, (t - a.at) / a.dur)
                a.step(a.ease(CGFloat(e)))
                if e >= 1 { if let d = a.done { fin.append(d) } } else { keep.append(a) }
            }
            acts = keep
            fin.forEach { $0() }
            busy = true
        }
        if let e = env, e.fly(dt) { busy = true }
        // 手里那样走到哪了
        if let r0 = kRun {
            if r0.t0 == nil { kRun!.t0 = now - 0.008 }
            let r = kRun!
            let e = min(1, CGFloat((now - r.t0!) / r.dur))
            let L = env != nil ? 0.30 : RackScene.lift
            if r.to > r.from {
                let t1: CGFloat = 0.28
                k = e < t1 ? L * (1 - pow(1 - e / t1, 2)) : L + (1 - L) * (1 - pow(1 - (e - t1) / (1 - t1), 3.2))
            } else {
                let t1: CGFloat = 0.68
                k = e < t1 ? r.from + (L - r.from) * Self.inOut(e / t1) : L * (1 - pow((e - t1) / (1 - t1), 1.8))
            }
            if e >= 1 {
                k = r.to
                kRun = nil
                stay = false
                if r.to == 0 {
                    drop()
                    busy = true
                    return
                }
                bar(true)
            }
            busy = true
        }
        if let g = spinGoal { if spring(&spin, &spinV, to: g, w: kRun?.to == 0 ? 15 : 11, z: 0.86, dt: dt) { spinGoal = nil } else { busy = true } }
        if dyFree, !spring(&dy, &dyV, to: 0, w: kRun?.to == 0 ? 11 : 14, z: 0.9, dt: dt) { busy = true }
        let kk = max(0, min(1, (k - 0.26) / 0.74))
        if let s = mine {
            if mode == .turn || (kRun?.to == 0 && abs(v) > 0.3) { veilMul *= exp(-dt / 0.02) }
            if let l = landing {
                if l.1 == nil { landing!.1 = now }
                let u = min(1, CGFloat((now - landing!.1!) / 0.72))
                let e = Float(Self.inOut(u))
                let a = l.0
                let b = rack.heldPose
                let sa = simd_length(a.columns.0)
                let p0 = simd_make_float3(a.columns.3)
                let q0 = simd_quatf(
                    simd_float3x3(
                        simd_normalize(simd_make_float3(a.columns.0)), simd_normalize(simd_make_float3(a.columns.1)),
                        simd_normalize(simd_make_float3(a.columns.2))))
                let sc = sa * 0.9 + (1 - sa * 0.9) * e
                var m = simd_float4x4(simd_slerp(q0, b.q, e))
                m.columns.0 *= sc
                m.columns.1 *= sc
                m.columns.2 *= sc
                let p = p0 + (b.p - p0) * e + SIMD3<Float>(0, 0.10 * sin(.pi * e), 0.1 * sin(.pi * e))
                m.columns.3 = SIMD4(p.x, p.y, p.z, 1)
                rack.nodes[s].simdWorldTransform = m
                rack.nodes[s].isHidden = false
                swap?.card.isHidden = true
                swap = nil
                rack.lay(p, 1, 0)
                if u >= 1 {
                    landing = nil
                    bar(true)
                }
                busy = true
            } else {
                rack.hold(s, k, spin: spin, dy: dy * min(1, kk), tilt: 0)
                rack.carry(s, kk, spin: spin)
            }
            rack.defocus(veilK)
        } else if let e = env, stage == .shut || kRun != nil || (wide && sel == nil) {
            seat(e, k, over: wide ? -0.32 * e.lid - 0.12 * max(0, min(1, (e.rise - 0.24) / 0.50)) : 0)
            rack.glow(kk)  // 横窗口矮：盖子翻开、明信片抽出来的时候信封跟着往下让，不冲出窗口上沿
            rack.lay(simd_make_float3(e.node.simdWorldTransform.columns.3), kk, spin)
            rack.defocus(stay ? 1 : veilK)
        }
        // 洗到后面去的那封：往上让开，缩回信插最后头
        if let l = leaving {
            if l.1 == nil { leaving!.1 = now }
            let u = min(1, CGFloat((now - leaving!.1!) / 0.62))
            let e = Self.inOut(u)
            let n = l.0.node
            let sp = spin
            spin = 0
            let keepDy = dy
            dy = 0
            seat(l.0, 1 - 0.7 * e, over: 1.3 * sin(.pi * min(1, u * 1.1)))
            spin = sp
            dy = keepDy
            n.simdPosition.z -= Float(0.5 * e)
            n.opacity = 1 - max(0, (u - 0.55) / 0.45)
            if u >= 1 {
                n.removeFromParentNode()
                leaving = nil
            }
            busy = true
        }
        // 地图
        if let r0 = mapRun {
            if r0.t0 == nil { mapRun!.t0 = now - 0.008 }
            let r = mapRun!
            let e = min(1, CGFloat((now - r.t0!) / 0.78))
            mapK = max(0.001, r.from + (r.to - r.from) * e)
            layMap()
            rack.glow(mapK)
            rack.defocus(veilK)
            busy = true
            if e >= 1 {
                mapRun = nil
                if r.to == 1 {
                    mapK = 1
                    if let m = map {
                        bringSubviewToFront(m)
                        m.isHidden = false
                        m.enter(leafRect) { [weak self] in
                            m.isUserInteractionEnabled = true
                            self?.scn.isHidden = true
                        }
                    }
                } else {
                    mapK = 0
                    rack.props.map.simdTransform = mapHome
                    rack.props.unfold(0)
                    rack.props.lift(rack.props.map, false)
                    rack.unveil()
                    soft.impactOccurred(intensity: 0.7)
                }
            }
        }
    }
    /// 落回去了
    private func drop() {
        if let e = env {
            e.node.removeFromParentNode()
            env = nil
            if let a = ready[e.letter.id] { rack.props.front(a.front, RackArt.envColor(e.letter.env ?? Envelope())) }
            rack.props.envs.first?.isHidden = false
            rack.unlay()
            rack.glow(0)
            rack.unveil()
            Task { await props() }
        } else if let i = at {
            sel = nil
            rack.carry(nil, 0)
            rack.unveil()
            rack.place(i)
            if let t = thumbs[rack.cards[i].id] { rack.setArt(i, front: t.0, back: t.1) }
            swayV += 0.05
            if spare == nil { lay() }
        }
        defer { if stale != nil { Task { await adopt() } } }
        sel = nil
        fresh()
        soft.impactOccurred(intensity: 0.8)
    }
}
/// 第一帧画完叫一声
private final class FirstFrame: NSObject, SCNSceneRendererDelegate, @unchecked Sendable {
    private let done: @MainActor () -> Void
    private var said = false
    init(_ d: @escaping @MainActor () -> Void) { done = d }
    func renderer(_ r: any SCNSceneRenderer, didRenderScene s: SCNScene, atTime t: TimeInterval) {
        guard !said else { return }
        said = true
        DispatchQueue.main.async { MainActor.assumeIsolated { self.done() } }
    }
}
/// CADisplayLink 不直接拿着页（拿着就不放）
@MainActor private final class PageTicker: NSObject {
    weak var v: RackPage?
    init(_ v: RackPage) { self.v = v }
    @objc func tick() { v?.tick() }
}
