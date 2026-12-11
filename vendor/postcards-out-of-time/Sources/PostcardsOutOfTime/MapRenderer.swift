import CoreText
import Metal
import UIKit
import simd

// 足迹那张图的底子：海岸线、路、点和地名全在显卡里画。拖、捏、飞都只改一个镜头，一帧不用重描。
// 先画一张「离岸多远」（半分辨率，取最近），海水的淡彩、沿岸那几道水纹、陆地边上的晕都照它来。

struct MapUniforms { var view, cam, ink, paper, sea, soil, gold, k, lit, shade, gm, go, gw: SIMD4<Float> }  // 跟下面着色器里的 U 一一对上
struct MapSprite { var rect, uv, k: SIMD4<Float> }  // k：哪种（0 字 1 点）、浓淡、实心、半径

final class MapRenderer: @unchecked Sendable {
    let dev: MTLDevice, queue: MTLCommandQueue
    struct Lod { var segs: MTLBuffer, n: Int, fan: MTLBuffer, m: Int, upTo: CGFloat }
    private(set) var lods: [Lod] = []
    let distP, bgP, fanP, landP, coastP, roadP, sprP, lightP: MTLRenderPipelineState, sAny, sInv, sIn: MTLDepthStencilState
    var leaf: MTLTexture?  // 窗外的枝叶，跟架子那页同一份
    static let msaa = 4

    init?(_ d: MTLDevice, _ q: MTLCommandQueue, land: CGPath, leaf f: MTLTexture?) {
        dev = d
        queue = q
        leaf = f
        guard let lib = WindowLight.build(d, Self.metal, "地图") else { return nil }
        func pipe(_ v: String, _ f: String?, blend: Int = 1, dist: Bool = false, write: Bool = true) -> MTLRenderPipelineState? {
            let p = MTLRenderPipelineDescriptor()
            p.vertexFunction = lib.makeFunction(name: v)
            p.fragmentFunction = f.flatMap { lib.makeFunction(name: $0) }
            let c = p.colorAttachments[0]!
            c.pixelFormat = dist ? .r8Unorm : .bgra8Unorm
            c.writeMask = write ? .all : []
            if !dist {
                p.rasterSampleCount = Self.msaa
                p.stencilAttachmentPixelFormat = .stencil8
            }
            if dist {
                c.isBlendingEnabled = true
                c.rgbBlendOperation = .max
                c.alphaBlendOperation = .max
                c.sourceRGBBlendFactor = .one
                c.destinationRGBBlendFactor = .one
                c.sourceAlphaBlendFactor = .one
                c.destinationAlphaBlendFactor = .one
            } else if blend == 1 {
                c.isBlendingEnabled = true
                c.sourceRGBBlendFactor = .one
                c.sourceAlphaBlendFactor = .one
                c.destinationRGBBlendFactor = .oneMinusSourceAlpha
                c.destinationAlphaBlendFactor = .oneMinusSourceAlpha
            } else if blend == 2 {
                c.isBlendingEnabled = true
                c.sourceRGBBlendFactor = .destinationColor
                c.destinationRGBBlendFactor = .zero
                c.sourceAlphaBlendFactor = .zero
                c.destinationAlphaBlendFactor = .one
            }
            return try? d.makeRenderPipelineState(descriptor: p)
        }
        guard let a = pipe("segV", "distF", dist: true), let b = pipe("fullV", "bgF", blend: 0),
            let c = pipe("fanV", "noneF", blend: 0, write: false), let e = pipe("fullV", "landF", blend: 0), let f = pipe("segV", "coastF"),
            let g = pipe("roadV", "roadF"), let h = pipe("sprV", "sprF"), let i = pipe("fullV", "lightF", blend: 2)
        else { return nil }
        distP = a
        bgP = b
        fanP = c
        landP = e
        coastP = f
        roadP = g
        sprP = h
        lightP = i
        func sten(_ cmp: MTLCompareFunction, _ op: MTLStencilOperation) -> MTLDepthStencilState {
            let s = MTLDepthStencilDescriptor()
            let t = MTLStencilDescriptor()
            t.stencilCompareFunction = cmp
            t.depthStencilPassOperation = op
            t.readMask = 255
            t.writeMask = 255
            s.frontFaceStencil = t
            s.backFaceStencil = t
            return d.makeDepthStencilState(descriptor: s)!
        }
        sAny = sten(.always, .keep)
        sInv = sten(.always, .invert)
        sIn = sten(.notEqual, .keep)
        // 海岸线：原来是一格一格的折线，近看有棱角，先磨圆一道；远看用疏一点的
        var rings: [[SIMD2<Float>]] = []
        land.applyWithBlock { e in
            switch e.pointee.type {
            case .moveToPoint: rings.append([SIMD2(Float(e.pointee.points[0].x), Float(e.pointee.points[0].y))])
            case .addLineToPoint: rings[rings.count - 1].append(SIMD2(Float(e.pointee.points[0].x), Float(e.pointee.points[0].y)))
            default: break
            }
        }
        rings = rings.map { r in
            var q = r
            if q.count > 1, q.first == q.last { q.removeLast() }
            return q
        }.filter { $0.count > 2 }
        let edge = { (p: SIMD2<Float>) in abs(p.x) > 1268 }
        func round(_ r: [SIMD2<Float>]) -> [SIMD2<Float>] {
            var o: [SIMD2<Float>] = []
            for i in r.indices {
                let a = r[i]
                let b = r[(i + 1) % r.count]
                if edge(a) && edge(b) { o += [a, b] } else { o += [a * 0.75 + b * 0.25, a * 0.25 + b * 0.75] }
            }
            return o
        }
        func thin(_ r: [SIMD2<Float>], _ t: Float) -> [SIMD2<Float>] {
            var o = [r[0]]
            for p in r.dropFirst() where simd_distance(p, o.last!) >= t { o.append(p) }
            return o
        }
        for (rs, up) in [
            (rings.map { thin($0, 2.4) }.filter { $0.count > 3 }, CGFloat(0.36)), (rings.map(round), 0.95), (rings.map { round(round($0)) }, 99),
        ] {
            var s: [SIMD4<Float>] = []
            var f: [SIMD2<Float>] = []
            for r in rs {
                for i in r.indices {
                    let a = r[i]
                    let b = r[(i + 1) % r.count]
                    if !(edge(a) && edge(b)) { s.append(SIMD4(a.x, a.y, b.x, b.y)) }
                    if i > 0, i + 1 < r.count { f += [r[0], a, b] }
                }
            }
            guard let x = d.makeBuffer(bytes: s, length: s.count * 16), let y = d.makeBuffer(bytes: f, length: f.count * 8) else { return nil }
            lods.append(Lod(segs: x, n: s.count, fan: y, m: f.count, upTo: up))
        }
    }
    static func upload(_ d: MTLDevice, _ im: CGImage, mip: Bool = false) -> MTLTexture? {
        let w = im.width
        let h = im.height
        guard
            let c = CGContext(
                data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: RackArt.rgb,
                bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        else { return nil }
        c.draw(im, in: CGRect(x: 0, y: 0, width: w, height: h))
        let t = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: w, height: h, mipmapped: false)
        t.usage = .shaderRead
        t.storageMode = .shared
        guard let x = d.makeTexture(descriptor: t), let p = c.data else { return nil }
        x.replace(region: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0, withBytes: p, bytesPerRow: w * 4)
        return x
    }
    static let metal = """
        #include <metal_stdlib>
        using namespace metal;
        """ + "\n" + WindowLight.pane + """

            struct U { float4 view, cam, ink, paper, sea, soil, gold, k, lit, shade, gm, go, gw; };   // view: 宽 高 像素倍数 倍率；cam: 看着哪儿、那儿在屏上哪儿；k: 岸边多宽 走到哪 夜 影子
            static float4 ndc(float2 p, constant U& u) { return float4(p.x / u.view.x * 2 - 1, 1 - p.y / u.view.y * 2, 0, 1); }
            static float2 scr(float2 w, constant U& u) { return (w - u.cam.xy) * u.view.w + u.cam.zw; }
            struct Seg { float4 pos [[position]]; float2 p; float2 a [[flat]]; float2 b [[flat]]; float r [[flat]]; };
            vertex Seg segV(uint v [[vertex_id]], uint i [[instance_id]], const device float4* s [[buffer(0)]], constant U& u [[buffer(1)]], constant float& r [[buffer(2)]]) {
                float2 a = scr(s[i].xy, u), b = scr(s[i].zw, u), d = b - a; float l = length(d); d = l > 1e-4 ? d / l : float2(1, 0); float2 n = float2(-d.y, d.x);
                Seg o; o.p = ((v & 1) ? b + d * r : a - d * r) + n * ((v & 2) ? r : -r); o.a = a; o.b = b; o.r = r; o.pos = ndc(o.p, u); return o;
            }
            static float seg(float2 p, float2 a, float2 b) { float2 d = b - a; float t = clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0.0, 1.0); return length(p - a - d * t); }
            fragment float4 distF(Seg i [[stage_in]]) { return float4(1 - min(1.0, seg(i.p, i.a, i.b) / i.r)); }
            fragment float4 coastF(Seg i [[stage_in]], constant U& u [[buffer(0)]]) { float px = 1 / u.view.z, a = 1 - smoothstep(0.38 - px * 0.5, 0.38 + px, seg(i.p, i.a, i.b)); return float4(u.ink.rgb, 1) * a * u.ink.a; }
            struct Full { float4 pos [[position]]; float2 p; };
            vertex Full fullV(uint v [[vertex_id]], constant U& u [[buffer(1)]]) { Full o; o.p = float2((v & 1) ? u.view.x : 0, (v & 2) ? u.view.y : 0); o.pos = ndc(o.p, u); return o; }
            constexpr sampler sm(filter::linear, address::clamp_to_edge);
            // 这一点照不照得到：整张纸斜在窗前，拖地图的时候窗影不动
            static float pane(float2 p, constant U& u, texture2d<float> leaf) { GW w; w.m = u.gm; w.o = u.go; w.w = u.gw; w.o.z = w.o.z * 1.6 + 0.05; float2 q = (p - u.view.xy * float2(0.5, 0.46)) / u.view.x * 5.6; return gwLight(float2(q.x, -q.y), w, leaf); }
            fragment float4 bgF(Full i [[stage_in]], constant U& u [[buffer(0)]], texture2d<float> dt [[texture(0)]], texture2d<float> lf [[texture(1)]]) {
                float n = dt.sample(sm, i.p / u.view.xy).r, d = (1 - n) * u.k.x; float3 c = mix(u.paper.rgb, u.sea.rgb, 0.34 + 0.66 * n * n);
                float2 w = (i.p - u.cam.zw) / u.view.w + u.cam.xy; float2 g = abs(fract(w / float2(106.066, 150) + 0.5) - 0.5) * float2(106.066, 150) * u.view.w; float gl = max(1 - smoothstep(0.15, 0.6, g.x), 1 - smoothstep(0.15, 0.6, g.y)); c = mix(c, u.ink.rgb, gl * 0.07);
                if (n > 0.004) { float3 q = float3(0.20, 0.44, 0.74) * u.k.x, e = 1 - smoothstep(float3(0.10), float3(0.62), abs(float3(d) - q)); c = mix(c, u.ink.rgb, dot(e, float3(0.26, 0.17, 0.09)) * u.ink.a); }
                if (u.k.z > 0.5) c += u.lit.rgb * pane(i.p, u, lf) * u.lit.a;
                return float4(c, 1);
            }
            vertex float4 fanV(uint v [[vertex_id]], const device float2* s [[buffer(0)]], constant U& u [[buffer(1)]]) { return ndc(scr(s[v], u), u); }
            fragment float4 noneF() { return float4(0); }
            fragment float4 landF(Full i [[stage_in]], constant U& u [[buffer(0)]], texture2d<float> dt [[texture(0)]], texture2d<float> lf [[texture(1)]]) { float n = dt.sample(sm, i.p / u.view.xy).r; float3 c = mix(u.soil.rgb, mix(u.soil.rgb, u.gold.rgb, 0.16), n * n * n); if (u.k.z > 0.5) c += u.lit.rgb * pane(i.p, u, lf) * u.lit.a; return float4(c, 1); }
            struct Road { float4 pos [[position]]; float side, len, at; };
            vertex Road roadV(uint v [[vertex_id]], const device float4* s [[buffer(0)]], constant U& u [[buffer(1)]]) { float4 a = s[(v >> 1) * 2], b = s[(v >> 1) * 2 + 1]; Road o; o.side = ((v & 1) ? 1 : -1) * 2.0; o.pos = ndc(scr(a.xy, u) + a.zw * o.side, u); o.len = b.x * u.view.w; o.at = b.y; return o; }
            fragment float4 roadF(Road i [[stage_in]], constant U& u [[buffer(0)]]) {
                float px = 1 / u.view.z, past = 1 - smoothstep(0.0, 0.012, i.at - u.k.y), w = 0.46, a = 1 - smoothstep(w - px * 0.5, w + px, abs(i.side));
                float f = abs(fract(i.len / 5.5) - 0.5) * 5.5, dot = 1 - smoothstep(0.5, 1.1, length(float2(f, i.side))); return float4(u.gold.rgb, 1) * mix(dot * 0.42, a * 0.78, past);
            }
            struct Spr { float4 rect, uv, k; };
            struct SO { float4 pos [[position]]; float2 uv, q; float4 k [[flat]]; };
            vertex SO sprV(uint v [[vertex_id]], uint i [[instance_id]], const device Spr* s [[buffer(0)]], constant U& u [[buffer(1)]]) { float2 c = float2(v & 1, (v >> 1) & 1); Spr r = s[i]; SO o; o.pos = ndc(r.rect.xy + c * r.rect.zw, u); o.uv = r.uv.xy + c * r.uv.zw; o.q = (c - 0.5) * r.rect.zw; o.k = r.k; return o; }
            fragment float4 sprF(SO i [[stage_in]], constant U& u [[buffer(0)]], texture2d<float> at [[texture(0)]]) {
                if (i.k.x < 0.5) return at.sample(sm, i.uv) * i.k.y;
                float px = 1 / u.view.z, d = length(i.q), r = i.k.w;
                if (i.k.x > 1.5) { float h = exp(-pow(max(0.0, d - r) / 5.0, 2.0)) * 0.30; return float4(u.gold.rgb, 1) * h * i.k.y; }
                float o = 1 - smoothstep(r - px * 0.5, r + px, d), n = 1 - smoothstep(r - 1.2 - px * 0.5, r - 1.2 + px, d); float3 c = mix(u.gold.rgb, mix(u.soil.rgb, u.gold.rgb, i.k.z), n); return float4(c, 1) * o * i.k.y;
            }
            // 窗光和折痕：斜照在纸上，拖地图的时候它不动
            fragment float4 lightF(Full i [[stage_in]], constant U& u [[buffer(0)]], texture2d<float> lt [[texture(0)]]) {
                float2 q = i.p / u.view.xy; float3 m = mix(u.shade.rgb, u.lit.rgb, pane(i.p, u, lt));
                float x = fract(q.x * 3 + 0.0001) * u.view.x / 3, e = min(x, u.view.x / 3 - x); bool in = q.x > 0.2 && q.x < 0.8; if (in) m *= 1 - (x < u.view.x / 6 ? 0.045 : 0.018) * exp(-e / 7.0) * (u.k.z > 0.5 ? 0 : 1);
                return float4(m, 1);
            }
            """
}

/// 画出来的那一层
final class MapCanvas: UIView {
    override class var layerClass: AnyClass { CAMetalLayer.self }
    private var ml: CAMetalLayer { layer as! CAMetalLayer }
    private let c: MapRenderer
    private var dist: MTLTexture?, color: MTLTexture?, sten: MTLTexture?
    private(set) var gpu: [Double] = []
    init(_ c: MapRenderer) {
        self.c = c
        super.init(frame: .zero)
        ml.device = c.dev
        ml.pixelFormat = .bgra8Unorm
        ml.framebufferOnly = true
        ml.isOpaque = true
        isOpaque = true
        isUserInteractionEnabled = false
        ml.contentsScale = UIScreen.main.scale
    }
    required init?(coder: NSCoder) { fatalError() }
    private func fit() {
        let s = ml.contentsScale
        let w = Int(bounds.width * s)
        let h = Int(bounds.height * s)
        guard w > 8, h > 8, color?.width != w || color?.height != h else { return }
        ml.drawableSize = CGSize(width: w, height: h)
        func t(_ f: MTLPixelFormat, _ w: Int, _ h: Int, ms: Bool) -> MTLTexture? {
            let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: f, width: w, height: h, mipmapped: false)
            if ms {
                d.textureType = .type2DMultisample
                d.sampleCount = MapRenderer.msaa
                d.usage = .renderTarget
            } else {
                d.usage = [.renderTarget, .shaderRead]
            }
            #if targetEnvironment(simulator)
                d.storageMode = .private
            #else
                d.storageMode = ms ? .memoryless : .private
            #endif
            return c.dev.makeTexture(descriptor: d)
        }
        dist = t(.r8Unorm, w / 2, h / 2, ms: false)
        color = t(.bgra8Unorm, w, h, ms: true)
        sten = t(.stencil8, w, h, ms: true)
    }
    func render(_ u0: MapUniforms, s: CGFloat, road: MTLBuffer?, legs: [(Int, Int)], atlas: MTLTexture?, sprites: [MapSprite]) {
        fit()
        guard let dist, let color, let sten, let cb = c.queue.makeCommandBuffer(), let lod = c.lods.first(where: { s <= $0.upTo }) else { return }
        var u = u0
        let US = MemoryLayout<MapUniforms>.stride
        let a = MTLRenderPassDescriptor()
        a.colorAttachments[0].texture = dist
        a.colorAttachments[0].loadAction = .clear
        a.colorAttachments[0].clearColor = MTLClearColor()
        a.colorAttachments[0].storeAction = .store
        if let e = cb.makeRenderCommandEncoder(descriptor: a) {
            var r = u.k.x
            e.setRenderPipelineState(c.distP)
            e.setVertexBuffer(lod.segs, offset: 0, index: 0)
            e.setVertexBytes(&u, length: US, index: 1)
            e.setVertexBytes(&r, length: 4, index: 2)
            e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: lod.n)
            e.endEncoding()
        }
        guard let dr = ml.nextDrawable() else { return }
        let b = MTLRenderPassDescriptor()
        b.colorAttachments[0].texture = color
        b.colorAttachments[0].resolveTexture = dr.texture
        b.colorAttachments[0].loadAction = .dontCare
        b.colorAttachments[0].storeAction = .multisampleResolve
        b.stencilAttachment.texture = sten
        b.stencilAttachment.loadAction = .clear
        b.stencilAttachment.storeAction = .dontCare
        guard let e = cb.makeRenderCommandEncoder(descriptor: b) else { return }
        e.setVertexBytes(&u, length: US, index: 1)
        e.setFragmentBytes(&u, length: US, index: 0)
        e.setFragmentTexture(dist, index: 0)
        e.setFragmentTexture(c.leaf, index: 1)
        e.setStencilReferenceValue(0)
        e.setDepthStencilState(c.sAny)
        e.setRenderPipelineState(c.bgP)
        e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        e.setDepthStencilState(c.sInv)
        e.setRenderPipelineState(c.fanP)
        e.setVertexBuffer(lod.fan, offset: 0, index: 0)
        e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: lod.m)
        e.setDepthStencilState(c.sIn)
        e.setRenderPipelineState(c.landP)
        e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        e.setDepthStencilState(c.sAny)
        var r: Float = 1.4
        e.setRenderPipelineState(c.coastP)
        e.setVertexBuffer(lod.segs, offset: 0, index: 0)
        e.setVertexBytes(&r, length: 4, index: 2)
        e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: lod.n)
        if let l = c.leaf, u.k.w > 0 {
            e.setRenderPipelineState(c.lightP)
            e.setFragmentTexture(l, index: 0)
            e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        }
        if let road {
            e.setRenderPipelineState(c.roadP)
            e.setVertexBuffer(road, offset: 0, index: 0)
            for (o, n) in legs { e.drawPrimitives(type: .triangleStrip, vertexStart: o, vertexCount: n) }
        }
        if !sprites.isEmpty, let atlas, let q = c.dev.makeBuffer(bytes: sprites, length: sprites.count * MemoryLayout<MapSprite>.stride) {
            e.setRenderPipelineState(c.sprP)
            e.setVertexBuffer(q, offset: 0, index: 0)
            e.setFragmentTexture(atlas, index: 0)
            e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: sprites.count)
        }
        e.endEncoding()
        cb.present(dr)
        cb.addCompletedHandler { [weak self] b in
            let t = (b.gpuEndTime - b.gpuStartTime) * 1000
            DispatchQueue.main.async { if let s = self, s.gpu.count < 5000 { s.gpu.append(t) } }
        }
        cb.commit()
    }
}
