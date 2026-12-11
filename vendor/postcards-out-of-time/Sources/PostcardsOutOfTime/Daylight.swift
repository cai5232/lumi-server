import CoreGraphics
import Foundation
import Metal
import simd

// 光照真实的钟点走。太阳按日期、钟点、东京的经纬度算，早上从左边斜进来，傍晚从右边拖得很长；天黑以后换成月光，也从左走到右，屋里点一盏小灯。
// 窗影不是图片，是显卡照太阳的方向现画的，所以时间一动它就跟着挪、跟着斜。

/// 外面的天气：由 PostcardSource.weather() 给，拿不到就当晴天 / The weather outside, from PostcardSource.weather(). Clear sky if unknown.
public struct Weather: Equatable, Sendable {
    public var cloud = 0.0, rain = 0.0, snow = 0.0, fog = 0.0, storm = false  // 都是 0…1
    public static let clear = Weather()
    /// 天气代码（WMO）+ 云量（0–100）；都没有当晴天 / WMO weather code and cloud cover in percent. Open-Meteo returns exactly these.
    public init(code: Int?, cloud c: Double?) {
        let k = code ?? 0
        switch k {
        case 1: cloud = 0.14
        case 2: cloud = 0.45
        case 3: cloud = 0.96
        case 45, 48:
            cloud = 0.9
            fog = 1
        case 51, 53, 55:
            cloud = 0.95
            rain = 0.35
        case 56, 57, 66, 67:
            cloud = 1
            rain = 0.4
            snow = 0.35
        case 61, 80:
            cloud = 1
            rain = 0.55
        case 63, 81:
            cloud = 1
            rain = 0.78
        case 65, 82:
            cloud = 1
            rain = 1
        case 71, 73, 77, 85:
            cloud = 0.96
            snow = 0.6
        case 75, 86:
            cloud = 1
            snow = 1
        case 95...99:
            cloud = 1
            rain = 1
            storm = true
        default: break
        }
        if let c, k <= 3 { cloud = max(0, min(1, c / 100)) }
    }
    public init() {}
}

struct Daylight: Equatable {
    var el = 30.0, side = -0.4, high = 0.6, moon = false  // 太阳高度（度）；从哪边来 -1…1；抬多高（弧度）
    var sun = SIMD3<Float>(1, 0.95, 0.88), sunK: Float = 1  // 直射光的颜色和多亮（没有就是 0）
    var air = SIMD3<Float>(0.95, 0.97, 1), airK: Float = 1  // 屋里漫着的光：影子里是什么颜色
    var top = SIMD3<Float>(0.8, 0.9, 1), low = SIMD3<Float>(0.95, 0.98, 1)  // 窗外的天，上头和天边
    var dusk: Float = 0  // 日出日落那一阵：天边的光从窗口漫进来
    var flake: Float = 0  // 窗外在下雪：光里有一点点雪影
    var wet: Float = 0, soft: Float = 0  // 玻璃上挂着雨；影子化开多少
    var lamp: Float = 0  // 屋里那盏灯
    nonisolated(unsafe) static var lat = 35.68, lon = 139.69

    /// 太阳多高、走到一天里的哪儿（-1 日出，0 正午，1 日落）；落下去以后 arc 是夜里走到哪儿
    static func place(_ d: Date) -> (el: Double, day: Double, arc: Double) {
        let t = d.timeIntervalSince1970 / 86400 + 2440587.5 - 2451545.0
        let g = (357.529 + 0.98560028 * t) * .pi / 180
        let q = 280.459 + 0.98564736 * t
        let L = (q + 1.915 * sin(g) + 0.020 * sin(2 * g)) * .pi / 180
        let e = 23.439 * .pi / 180
        let dec = asin(sin(e) * sin(L))
        let ra = atan2(cos(e) * sin(L), cos(L))
        let st = (18.697374558 + 24.06570982441908 * t) * 15 + lon
        let f = lat * .pi / 180
        var h = (st * .pi / 180 - ra).truncatingRemainder(dividingBy: 2 * .pi)
        if h > .pi { h -= 2 * .pi }
        if h < -.pi { h += 2 * .pi }
        let el = asin(sin(f) * sin(dec) + cos(f) * cos(dec) * cos(h)) * 180 / .pi
        let h0 = acos(max(-1, min(1, -tan(f) * tan(dec))))
        let n = h > 0 ? h - h0 : h + 2 * .pi - h0
        return (el, h / h0, n / (2 * .pi - 2 * h0) * 2 - 1)
    }
    private static func mix(_ a: SIMD3<Float>, _ b: SIMD3<Float>, _ t: Double) -> SIMD3<Float> { a + (b - a) * Float(max(0, min(1, t))) }
    private static func st(_ a: Double, _ b: Double, _ x: Double) -> Double {
        let t = max(0, min(1, (x - a) / (b - a)))
        return t * t * (3 - 2 * t)
    }
    /// 照高度一段段接过去
    private static func ramp(_ x: Double, _ k: [(Double, SIMD3<Float>)]) -> SIMD3<Float> {
        if x <= k[0].0 { return k[0].1 }
        for i in 1..<k.count where x <= k[i].0 { return mix(k[i - 1].1, k[i].1, (x - k[i - 1].0) / (k[i].0 - k[i - 1].0)) }
        return k.last!.1
    }

    init() {}
    init(_ d: Date, _ w: Weather = .clear) {
        let p = Self.place(d)
        el = p.el
        let am = p.day < 0
        let e = el
        let up = Self.st(-0.8, 5, e)
        let dark = Self.st(-4, -11, e)
        moon = up <= 0
        if moon {
            side = p.arc * 0.62
            high = 0.66 - 0.20 * abs(p.arc)
            sunK = Float(dark)
            sun = SIMD3(0.62, 0.74, 1.0)
        } else {
            side = max(-1, min(1, p.day)) * 0.98
            high = (13 + max(0, e) * 0.60) * .pi / 180
            sunK = Float(up)
            sun =
                am
                ? Self.ramp(
                    e,
                    [
                        (0, SIMD3(1.0, 0.58, 0.46)), (6, SIMD3(1.0, 0.77, 0.62)), (14, SIMD3(1.0, 0.89, 0.77)), (28, SIMD3(1.0, 0.955, 0.885)),
                        (55, SIMD3(1.0, 0.985, 0.95)),
                    ])
                : Self.ramp(
                    e,
                    [
                        (0, SIMD3(1.0, 0.50, 0.28)), (6, SIMD3(1.0, 0.68, 0.40)), (14, SIMD3(1.0, 0.84, 0.64)), (28, SIMD3(1.0, 0.945, 0.86)),
                        (55, SIMD3(1.0, 0.985, 0.95)),
                    ])
        }
        air =
            am
            ? Self.ramp(
                e,
                [
                    (-14, SIMD3(0.815, 0.800, 0.935)), (-5, SIMD3(0.86, 0.86, 0.985)), (0, SIMD3(0.955, 0.915, 0.985)),
                    (6, SIMD3(0.945, 0.925, 0.99)), (16, SIMD3(0.938, 0.958, 1.0)), (30, SIMD3(0.948, 0.970, 1.0)),
                ])
            : Self.ramp(
                e,
                [
                    (-14, SIMD3(0.815, 0.800, 0.935)), (-5, SIMD3(0.85, 0.82, 0.98)), (0, SIMD3(0.94, 0.89, 0.985)), (6, SIMD3(0.93, 0.90, 0.99)),
                    (16, SIMD3(0.938, 0.950, 1.0)), (30, SIMD3(0.948, 0.970, 1.0)),
                ])
        airK = Float(0.62 + 0.30 * Self.st(-12, -1, e) + 0.08 * Self.st(0, 12, e))
        top =
            am
            ? Self.ramp(
                e,
                [
                    (-14, SIMD3(0.10, 0.13, 0.27)), (-6, SIMD3(0.30, 0.38, 0.64)), (0, SIMD3(0.62, 0.70, 0.90)), (10, SIMD3(0.80, 0.91, 0.985)),
                    (30, SIMD3(0.84, 0.945, 0.99)),
                ])
            : Self.ramp(
                e,
                [
                    (-14, SIMD3(0.10, 0.13, 0.27)), (-6, SIMD3(0.27, 0.31, 0.58)), (0, SIMD3(0.56, 0.57, 0.82)), (10, SIMD3(0.80, 0.89, 0.975)),
                    (30, SIMD3(0.84, 0.945, 0.99)),
                ])
        low =
            am
            ? Self.ramp(
                e,
                [
                    (-14, SIMD3(0.20, 0.25, 0.46)), (-6, SIMD3(0.82, 0.64, 0.74)), (0, SIMD3(1.0, 0.82, 0.76)), (10, SIMD3(1.0, 0.96, 0.91)),
                    (30, SIMD3(0.95, 0.985, 1.0)),
                ])
            : Self.ramp(
                e,
                [
                    (-14, SIMD3(0.17, 0.21, 0.40)), (-6, SIMD3(0.80, 0.50, 0.54)), (0, SIMD3(1.0, 0.68, 0.48)), (10, SIMD3(1.0, 0.90, 0.75)),
                    (30, SIMD3(0.95, 0.985, 1.0)),
                ])
        lamp = Float(Self.st(3, -7, e))
        defer { weather(w) }
        dusk = Float(Self.st(-9, -1, e) * (1 - Self.st(1, 9, e)))
    }
    /// 云一多，直射光就散了：影子化开、颜色退成珠光白；下雨再压一层蓝，白天也把小灯点上；下雪反而亮
    private mutating func weather(_ w: Weather) {
        guard w != .clear else { return }
        let o = Self.st(0.22, 0.95, w.cloud)
        let r = w.rain
        let s = w.snow
        let day = Self.st(-6, 8, el)
        let pearl = SIMD3<Float>(0.968, 0.962, 0.990)
        let blue = SIMD3<Float>(0.895, 0.920, 0.985)
        let white = SIMD3<Float>(0.972, 0.980, 1.0)
        sunK *= Float(1 - o * (moon ? 0.62 : 0.76) - r * 0.10)
        sun = Self.mix(sun, moon ? SIMD3(0.72, 0.80, 1.0) : SIMD3(0.975, 0.978, 1.0), o * 0.72)
        soft = Float(o * 0.55 + w.fog * 0.35 + r * 0.10)
        wet = Float(min(1, r * 1.15))
        flake = Float(s)
        air = Self.mix(air, Self.mix(Self.mix(pearl, blue, r), white, s), o * (0.45 + 0.35 * day))
        airK *= Float(1 + 0.02 * o - 0.10 * r * day - (w.storm ? 0.10 : 0) + 0.06 * s * day)
        let g = Float(Self.st(-12, 6, el))
        let up = Self.mix(Self.mix(SIMD3(0.845, 0.880, 0.945), SIMD3(0.715, 0.765, 0.870), r), SIMD3(0.93, 0.945, 0.98), s)
        let dn = Self.mix(Self.mix(SIMD3(0.925, 0.940, 0.970), SIMD3(0.830, 0.865, 0.930), r), SIMD3(0.97, 0.978, 0.99), s)
        let dark = SIMD3<Float>(0.15, 0.17, 0.29)
        top = Self.mix(top, dark + (up - dark) * g, o * 0.86)
        low = Self.mix(low, dark * 1.25 + (dn - dark * 1.25) * g, o * 0.80)
        dusk *= Float(1 - 0.55 * o)
        lamp = max(lamp, Float(day * (0.10 * o + 0.36 * r + (w.storm ? 0.16 : 0))))
        haze = o
    }
    private(set) var haze = 0.0
    /// 两份天光之间走到哪了（天气变了慢慢换过去）
    static func mix(_ a: Daylight, _ b: Daylight, _ t: Double) -> Daylight {
        func d(_ x: Double, _ y: Double) -> Double { x + (y - x) * t }
        func f(_ x: Float, _ y: Float) -> Float { x + (y - x) * Float(t) }
        var o = b
        o.side = d(a.side, b.side)
        o.high = d(a.high, b.high)
        o.sun = mix(a.sun, b.sun, t)
        o.sunK = f(a.sunK, b.sunK)
        o.air = mix(a.air, b.air, t)
        o.airK = f(a.airK, b.airK)
        o.top = mix(a.top, b.top, t)
        o.low = mix(a.low, b.low, t)
        o.dusk = f(a.dusk, b.dusk)
        o.wet = f(a.wet, b.wet)
        o.flake = f(a.flake, b.flake)
        o.soft = f(a.soft, b.soft)
        o.lamp = f(a.lamp, b.lamp)
        o.haze = d(a.haze, b.haze)
        return o
    }
    /// 低太阳穿过玻璃才折得出虹；光束也是斜着进来才看得见
    var prism: Double { moon ? 0 : pow(1 - haze, 3) * Double(sunK) * Self.st(1, 6, el) * (1 - 0.75 * Self.st(18, 34, el)) }
    var beam: Double { (1 - 0.8 * haze) * Double(sunK) * (moon ? 0.55 : 0.35 + 0.65 * (1 - Self.st(6, 30, el))) }
    /// 光从哪儿来（指着太阳）
    var dir: SIMD3<Float> {
        let a = side * 1.05
        let c = cos(high)
        return SIMD3(Float(c * sin(a)), Float(sin(high)), Float(c * cos(a)))
    }
}

/// 窗影：两扇一组的法式落地窗，上头一道弧，外头蹭着几枝叶子
final class WindowLight: @unchecked Sendable {
    let tex: MTLTexture, leaf: MTLTexture
    private let q: MTLCommandQueue, pipe: MTLRenderPipelineState
    struct W { var m: SIMD4<Float>, o: SIMD4<Float>, w: SIMD4<Float> }  // 斜、挪；o: 挪到哪、边多软、底子多亮；w: 玻璃上的雨
    static let reach: Float = 11.5  // 竖屏照得到多宽；横窗口要更宽
    static func lay(_ s: Daylight, reach r: Float = reach) -> W {
        let a = Float(s.side)
        let h = Float(s.high)
        // 光越斜，窗影拉得越长、歪得越多；太阳一走，整片跟着横过去
        let tall = 1 / (0.62 + 0.55 * h)
        let sh = -0.44 * a * (1.15 - 0.6 * h)
        return W(
            m: SIMD4(1.18, -0.16 * a, sh, 1.10 / tall),
            o: SIMD4(
                r > 12 ? 1.75 + a * (a < 0 ? 4.8 : 1.1) : 1.55 + a * 4.6, 1.9 - h * 2.4, 0.034 + 0.030 * abs(a) + s.soft * (r > 12 ? 0.13 : 0.62),
                s.moon ? 0.03 : 0.04), w: SIMD4(s.wet > 0.01 ? s.wet : -s.flake, r, r > 12 ? 400 : 4.15, r > 12 ? 1.75 : 1))  // 横窗口：只有一扇大窗的光斜着扫过去，别的地方留着静的墙
    }
    init?(_ d: MTLDevice, _ q: MTLCommandQueue) {
        self.q = q
        let t = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: 1536, height: 1536, mipmapped: true)
        t.usage = [.renderTarget, .shaderRead]
        t.storageMode = .private
        guard let x = d.makeTexture(descriptor: t), let lib = Self.build(d, Self.head + Self.metal, "窗影"), let l = Self.upload(d, q, Self.leaves())
        else { return nil }
        let p = MTLRenderPipelineDescriptor()
        p.vertexFunction = lib.makeFunction(name: "goV")
        p.fragmentFunction = lib.makeFunction(name: "goF")
        p.colorAttachments[0].pixelFormat = .bgra8Unorm
        guard let y = try? d.makeRenderPipelineState(descriptor: p) else { return nil }
        tex = x
        pipe = y
        leaf = l
    }
    func draw(_ s: Daylight, reach: Float = reach) {
        var w = Self.lay(s, reach: reach)
        let p = MTLRenderPassDescriptor()
        p.colorAttachments[0].texture = tex
        p.colorAttachments[0].loadAction = .dontCare
        p.colorAttachments[0].storeAction = .store
        guard let b = q.makeCommandBuffer(), let e = b.makeRenderCommandEncoder(descriptor: p) else { return }
        e.setRenderPipelineState(pipe)
        e.setFragmentBytes(&w, length: MemoryLayout<W>.stride, index: 0)
        e.setFragmentTexture(leaf, index: 0)
        e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        e.endEncoding()
        if let m = b.makeBlitCommandEncoder() {
            m.generateMipmaps(for: tex)
            m.endEncoding()
        }
        b.commit()
    }
    /// 同一段雨，给 SceneKit 的着色器用（那边不能写 static，函数名也要另起）
    static let rainS = """
        float mrHash(float2 p) { p = fract(p * float2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float mrNoise(float2 p) { float2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mrHash(i), mrHash(i + float2(1, 0)), f.x), mix(mrHash(i + float2(0, 1)), mrHash(i + float2(1, 1)), f.x), f.y); }
        float mrRain(float2 q) { float a = mrNoise(float2(q.x * 5.2 + mrNoise(q * float2(0.9, 0.55)) * 0.9, q.y * 0.30)), b = mrNoise(float2(q.x * 12.0 + mrNoise(q * 1.7) * 0.8, q.y * 1.1 + 7.0)), d = mrNoise(q * float2(9.0, 7.0) + 3.0); return a * 0.50 + b * 0.30 + d * 0.20; }
        """ + "\n"
    /// 编着色器；编不过要留一行，别悄悄没了
    static func build(_ d: MTLDevice, _ s: String, _ what: String) -> MTLLibrary? {
        do { return try d.makeLibrary(source: s, options: nil) } catch {
            NSLog("PostcardsOutOfTime: shader %@ failed to compile: %@", what, String(describing: error))
            return nil
        }
    }
    static let head = "#include <metal_stdlib>\nusing namespace metal;\n"
    /// 地图那页的纸上也用这一段，同一扇窗
    static let pane = """
        struct GW { float4 m, o, w; };
        static float gwHash(float2 p) { p = fract(p * float2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        static float gwNoise(float2 p) { float2 i = floor(p), f = fract(p); f = f * f * (3 - 2 * f); return mix(mix(gwHash(i), gwHash(i + float2(1, 0)), f.x), mix(gwHash(i + float2(0, 1)), gwHash(i + float2(1, 1)), f.x), f.y); }
        // 雨水顺着玻璃往下淌：一道道歪歪扭扭的亮暗
        static float gwRain(float2 q) { float a = gwNoise(float2(q.x * 5.0 + gwNoise(q * float2(1.3, 0.9)) * 1.6, q.y * 0.55)), b = gwNoise(float2(q.x * 13.0 + gwNoise(q * 2.1) * 2.0, q.y * 1.3 + 7.0)); return a * 0.62 + b * 0.38; }
        // 雪：一粒粒软软的影子，大小深浅都不一样（w.w.x 小于零 = 下雪）
        static float gwSnow(float2 q) { float o = 0; for (int j = 0; j < 2; j++) { float2 g = q * (j == 0 ? 1.9 : 3.3) + float(j) * 17.3, i = floor(g), f = fract(g); float2 c = 0.25 + 0.5 * float2(gwHash(i + 3.1), gwHash(i + 8.7)); float r = 0.07 + 0.10 * gwHash(i + 5.5); o = max(o, (1 - smoothstep(r * 0.35, r, length(f - c))) * step(0.30, gwHash(i + 1.9)) * (j == 0 ? 1.0 : 0.7)); } return o; }
        static float gwBox(float x, float a, float b, float s) { return smoothstep(a - s, a + s, x) - smoothstep(b - s, b + s, x); }
        // p：光里头的位置（世界单位），返回这儿有多少光
        static float gwLight(float2 p, GW w, texture2d<float> leaf) {
            constexpr sampler sm(filter::linear, mip_filter::linear, address::clamp_to_zero);
            float2 q = float2(dot(p, w.m.xy), dot(p, w.m.zw)) / w.w.w - w.o.xy; float s = w.o.z;
            float per = w.w.z, k = floor(q.x / per + 0.5), x = q.x - k * per, ax = abs(x), y = q.y;        // 一组窗占 4.15，中间隔着墙
            float col = gwBox(ax, 0.10, 1.40, s);                                                       // 两扇
            col *= 1 - 0.96 * gwBox(ax, 0.700, 0.792, s);                                                // 每扇中间一根细棂
            float arch = 5.6 + sqrt(max(0.0, 1.0 - (ax / 1.46) * (ax / 1.46))) * 1.15;                   // 上头一道弧
            float row = smoothstep(-5.6 - s, -5.6 + s, y) * (1 - smoothstep(arch - s, arch + s, y));
            float yy = fract((y + 5.6) / 1.12) * 1.12, bar = min(yy, 1.12 - yy); row *= 1 - 0.96 * (1 - smoothstep(0.046 - s, 0.046 + s, bar));
            float l = col * row;
            float2 u = float2(0.5 + (q.x + w.o.x * 0.35) / 11.0, 0.5 - (q.y - 1.0) / 11.0); float lv = leaf.sample(sm, u, bias(1.2 + w.o.z * 5.0)).r; l *= 1 - 0.80 * lv * (1 - 0.6 * saturate(w.o.z * 1.4));
            if (w.w.x > 0.01) l *= mix(1.0, (w.w.w > 1.2 ? 0.10 : 0.42) + (w.w.w > 1.2 ? 1.25 : 1.05) * smoothstep(0.22, 0.80, gwRain(w.w.w > 1.2 ? q * float2(1.5, 1.0) : q)), w.w.x);
            if (w.w.x < -0.01) l *= 1 + 0.62 * w.w.x * gwSnow(q);
            return w.o.w + (1 - w.o.w) * l;
        }
        """
    static let metal =
        pane + """
            struct GV { float4 pos [[position]]; float2 p; };
            vertex GV goV(uint v [[vertex_id]]) { float2 q = float2((v << 1) & 2, v & 2) * 2.0 - 1.0; GV o; o.pos = float4(q, 0, 1); o.p = q; return o; }
            fragment float4 goF(GV i [[stage_in]], constant GW& w [[buffer(0)]], texture2d<float> leaf [[texture(0)]]) { float l = gwLight(i.p * w.w.y, w, leaf); return float4(float3(l), 1); }
            """
    static func upload(_ d: MTLDevice, _ q: MTLCommandQueue, _ im: CGImage) -> MTLTexture? {
        let w = im.width
        let h = im.height
        guard
            let c = CGContext(
                data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(),
                bitmapInfo: CGImageAlphaInfo.none.rawValue)
        else { return nil }
        c.draw(im, in: CGRect(x: 0, y: 0, width: w, height: h))
        let t = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .r8Unorm, width: w, height: h, mipmapped: true)
        t.usage = .shaderRead
        t.storageMode = .shared
        guard let x = d.makeTexture(descriptor: t), let p = c.data, let b = q.makeCommandBuffer(), let e = b.makeBlitCommandEncoder() else {
            return nil
        }
        x.replace(region: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0, withBytes: p, bytesPerRow: w)
        e.generateMipmaps(for: x)
        e.endEncoding()
        b.commit()
        return x
    }
    /// 窗外的枝叶（白是叶子）
    static func leaves() -> CGImage {
        let S = 1024
        let c = CGContext(
            data: nil, width: S, height: S, bitsPerComponent: 8, bytesPerRow: S, space: CGColorSpaceCreateDeviceGray(),
            bitmapInfo: CGImageAlphaInfo.none.rawValue)!
        c.setFillColor(gray: 0, alpha: 1)
        c.fill(CGRect(x: 0, y: 0, width: S, height: S))
        c.setFillColor(gray: 1, alpha: 1)
        c.setStrokeColor(gray: 1, alpha: 1)
        c.setLineCap(.round)
        func leaf(_ p: CGPoint, _ a: CGFloat, _ l: CGFloat) {
            c.saveGState()
            c.translateBy(x: p.x, y: p.y)
            c.rotate(by: a)
            let m = CGMutablePath()
            m.move(to: .zero)
            m.addQuadCurve(to: CGPoint(x: l, y: 0), control: CGPoint(x: l * 0.42, y: l * 0.26))
            m.addQuadCurve(to: .zero, control: CGPoint(x: l * 0.42, y: -l * 0.26))
            c.addPath(m)
            c.fillPath()
            c.restoreGState()
        }
        func twig(_ p0: CGPoint, _ a0: CGFloat, _ n: Int, _ b: Int, _ z: CGFloat, _ deep: Int) {
            var p = p0
            var a = a0
            for k in 0..<n {
                let q = CGPoint(x: p.x + 21 * z * cos(a), y: p.y + 21 * z * sin(a))
                c.setLineWidth((deep == 0 ? 4.2 : 2.6) * (1 - 0.6 * CGFloat(k) / CGFloat(n)))
                c.move(to: p)
                c.addLine(to: q)
                c.strokePath()
                if k > 1 {
                    leaf(q, a + (k % 2 == 0 ? 0.85 : -0.85) + (seededRandom(b * 50 + k) - 0.5) * 0.6, (34 + 22 * seededRandom(b * 70 + k)) * z)
                }
                if deep == 0, k % 5 == 3 { twig(q, a + (k % 2 == 0 ? 0.7 : -0.7), 8, b * 9 + k, z * 0.86, 1) }
                p = q
                a += (seededRandom(b * 31 + k) - 0.47) * 0.22
            }
            leaf(p, a, 46 * z)
        }
        twig(CGPoint(x: 1010, y: 900), -2.75, 20, 1, 1.05, 0)
        twig(CGPoint(x: 900, y: 1010), -2.1, 15, 2, 0.95, 0)
        twig(CGPoint(x: -5, y: 620), 0.35, 12, 4, 0.9, 0)
        return c.makeImage()!
    }
    /// 玻璃折出来的一小道虹：就一道，边上、两头都化掉
    static func rainbow() -> CGImage {
        let W = 384
        let H = 192
        var b = [UInt8](repeating: 0, count: W * H * 4)
        let hue: [SIMD3<Float>] = [
            SIMD3(1.0, 0.56, 0.54), SIMD3(1.0, 0.78, 0.52), SIMD3(1.0, 0.95, 0.62), SIMD3(0.64, 0.95, 0.76), SIMD3(0.56, 0.84, 1.0),
            SIMD3(0.69, 0.68, 1.0), SIMD3(0.88, 0.68, 0.98),
        ]
        for y in 0..<H {
            let u = (Float(y) / Float(H) - 0.26) / 0.48
            guard u > 0, u < 1 else { continue }
            let q = u * Float(hue.count - 1)
            let i = min(hue.count - 2, Int(q))
            let c = hue[i] + (hue[i + 1] - hue[i]) * (q - Float(i))
            let e = pow(sin(.pi * u), 1.3)
            for x in 0..<W {
                let t = Float(x) / Float(W - 1)
                let a = e * pow(max(0, sin(.pi * pow(t, 0.8))), 2.2)
                let k = (y * W + x) * 4
                b[k] = UInt8(c.x * a * 255)
                b[k + 1] = UInt8(c.y * a * 255)
                b[k + 2] = UInt8(c.z * a * 255)
                b[k + 3] = UInt8(a * 255)
            }
        }
        return CGImage(
            width: W, height: H, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: W * 4, space: RackArt.rgb,
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: CGDataProvider(data: Data(b) as CFData)!,
            decode: nil, shouldInterpolate: true, intent: .defaultIntent)!
    }
}
