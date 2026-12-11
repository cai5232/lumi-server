import CoreImage
import CoreText
import ImageIO
import SceneKit

// 卡的正反两面、窗光、铁丝照见的屋子，全用代码画。
enum RackArt {
    static let rgb = CGColorSpace(name: CGColorSpace.sRGB)!
    static func ctx(_ w: Int, _ h: Int) -> CGContext {
        CGContext(
            data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: rgb, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    }
    static func load(_ u: URL, max m: Int) -> CGImage? {
        guard let s = CGImageSourceCreateWithURL(u as CFURL, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(
            s, 0,
            [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: m, kCGImageSourceShouldCacheImmediately: true]
                as CFDictionary)
    }
    static func g(_ v: CGFloat, _ a: CGFloat = 1) -> CGColor { CGColor(srgbRed: v, green: v, blue: v, alpha: a) }

    /// 底座落在台面上的影子：方的，贴着的地方深，往外化掉
    static func ground() -> CGImage {
        let S = 512
        let c = ctx(S, S)
        let k = CGFloat(S) / 7.6
        let w = 3.5 * k
        for (b, a) in [(16, 0.34), (46, 0.22), (90, 0.12)] as [(CGFloat, CGFloat)] {
            c.saveGState()
            c.setShadow(offset: CGSize(width: 0, height: 2000), blur: b, color: CGColor(srgbRed: 0.10, green: 0.11, blue: 0.13, alpha: a))
            c.setFillColor(g(0))
            c.fill(CGRect(x: 256 - w / 2, y: 256 - w / 2 - 2000, width: w, height: w))
            c.restoreGState()
        }
        return c.makeImage()!
    }
    /// 后墙：白色雕线墙板（竖屏左边露一条落地窗）。底色、起伏、哪儿是玻璃分三张：明暗不画死，光从哪边来，线脚就往哪边落影；窗里的天照钟点上色
    struct Wall: @unchecked Sendable { var base, bump, sky: Any }
    static func wall(wide: Bool = false) -> Wall {
        let W = wide ? 2560 : 1080
        let H = wide ? 1600 : 1920
        let gray = CGColorSpaceCreateDeviceGray()
        func one(_ f: (CGContext) -> Void, blur: Double) -> CGImage {
            let c = CGContext(
                data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W, space: gray, bitmapInfo: CGImageAlphaInfo.none.rawValue)!
            f(c)
            let im = CIImage(cgImage: c.makeImage()!, options: [.colorSpace: NSNull()])
            let b = im.clampedToExtent().applyingFilter("CIGaussianBlur", parameters: ["inputRadius": blur]).cropped(to: im.extent)
            return CIContext(options: [.workingColorSpace: NSNull(), .outputColorSpace: NSNull()]).createCGImage(
                b, from: im.extent, format: .L8, colorSpace: gray)!
        }
        func frame(_ r: CGRect, _ ear: CGFloat) -> CGPath {
            let p = CGMutablePath()
            if ear <= 0 {
                p.addRect(r)
                return p
            }
            p.move(to: CGPoint(x: r.minX + ear, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX - ear, y: r.minY))
            p.addArc(center: CGPoint(x: r.maxX, y: r.minY), radius: ear, startAngle: .pi, endAngle: .pi / 2, clockwise: true)
            p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - ear))
            p.addArc(center: CGPoint(x: r.maxX, y: r.maxY), radius: ear, startAngle: -.pi / 2, endAngle: -.pi, clockwise: true)
            p.addLine(to: CGPoint(x: r.minX + ear, y: r.maxY))
            p.addArc(center: CGPoint(x: r.minX, y: r.maxY), radius: ear, startAngle: 0, endAngle: -.pi / 2, clockwise: true)
            p.addLine(to: CGPoint(x: r.minX, y: r.minY + ear))
            p.addArc(center: CGPoint(x: r.minX, y: r.minY), radius: ear, startAngle: .pi / 2, endAngle: 0, clockwise: true)
            p.closeSubpath()
            return p
        }
        var moulds: [(CGRect, CGFloat, CGFloat)] = []
        var panes: [CGRect] = []
        // 横的：一整面雕线墙板，架子背后正好一整块
        let arches: [CGRect] = []
        let x0: CGFloat = wide ? -20 : 330
        if wide {
            for (x, w) in [(-196, 748), (608, 236), (900, 760), (1716, 236), (2008, 748)] as [(CGFloat, CGFloat)] {
                moulds.append((CGRect(x: x, y: 560, width: w, height: 850), 15, 40))
                moulds.append((CGRect(x: x + 32, y: 592, width: w - 64, height: 786), 6, 30))
                moulds.append((CGRect(x: x, y: 222, width: w, height: 258), 13, 0))
                moulds.append((CGRect(x: x + 25, y: 247, width: w - 50, height: 208), 5, 0))
            }
        } else {
            for (x, w) in [(376, 500), (930, 420)] as [(CGFloat, CGFloat)] {
                moulds.append((CGRect(x: x, y: 640, width: w, height: 1040), 17, 46))
                moulds.append((CGRect(x: x + 36, y: 676, width: w - 72, height: 968), 7, 34))
                moulds.append((CGRect(x: x, y: 250, width: w, height: 300), 15, 0))
                moulds.append((CGRect(x: x + 28, y: 278, width: w - 56, height: 244), 6, 0))
            }
        }
        if !wide {
            for x in 0..<2 {
                for y in [330, 770, 1210] as [CGFloat] { panes.append(CGRect(x: CGFloat(x) * 148 - 18, y: y, width: 132, height: 420)) }
            }
        }
        let rails: [(CGFloat, CGFloat)] =
            wide ? [(520, 17), (494, 6), (1474, 22), (1512, 9), (1446, 6)] : [(596, 20), (566, 7), (1752, 26), (1796, 10), (1718, 7)]
        /// 拱窗的洞口（往里缩 d）
        func hole(_ a: CGRect, _ d: CGFloat) -> CGPath {
            let r = a.insetBy(dx: d, dy: d)
            let p = CGMutablePath()
            let R = r.width / 2
            p.move(to: CGPoint(x: r.minX, y: r.minY))
            p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
            p.addArc(center: CGPoint(x: r.midX, y: r.maxY), radius: R, startAngle: .pi, endAngle: 0, clockwise: true)
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
            p.closeSubpath()
            return p
        }
        /// 窗棂：中间对开那根粗，每扇三格，拱里几根放射
        func bars(_ a: CGRect) -> [(CGPath, CGFloat)] {
            let m = CGMutablePath()
            let n = CGMutablePath()
            let cx = a.midX
            let R = a.width / 2
            m.move(to: CGPoint(x: cx, y: a.minY))
            m.addLine(to: CGPoint(x: cx, y: a.maxY))
            m.move(to: CGPoint(x: a.minX, y: a.maxY))
            m.addLine(to: CGPoint(x: a.maxX, y: a.maxY))
            for k in 1..<3 {
                let y = a.minY + (a.height) * CGFloat(k) / 3
                n.move(to: CGPoint(x: a.minX, y: y))
                n.addLine(to: CGPoint(x: a.maxX, y: y))
            }
            for t in [0.25, 0.5, 0.75] as [CGFloat] {
                n.move(to: CGPoint(x: cx + cos(.pi * t) * R * 0.36, y: a.maxY + sin(.pi * t) * R * 0.36))
                n.addLine(to: CGPoint(x: cx + cos(.pi * t) * R, y: a.maxY + sin(.pi * t) * R))
            }
            n.move(to: CGPoint(x: cx + R * 0.36, y: a.maxY))
            n.addArc(center: CGPoint(x: cx, y: a.maxY), radius: R * 0.36, startAngle: 0, endAngle: .pi, clockwise: false)
            return [(m, 17), (n, 9)]
        }
        func cut(_ c: CGContext, _ v: CGFloat, _ d: CGFloat) {
            for a in arches {
                c.addPath(hole(a, d))
                c.setFillColor(gray: v, alpha: 1)
                c.fillPath()
            }
        }
        // 高低：线脚一层层垒上去，中间高两边低
        let hi = one(
            { c in
                c.setFillColor(gray: 0.30, alpha: 1)
                c.fill(CGRect(x: 0, y: 0, width: W, height: H))
                for (r, t, e) in moulds {
                    for (k, v) in [(1.0, 0.42), (0.72, 0.58), (0.44, 0.74), (0.2, 0.82)] as [(CGFloat, CGFloat)] {
                        c.addPath(frame(r, e))
                        c.setStrokeColor(gray: v, alpha: 1)
                        c.setLineWidth(t * k)
                        c.strokePath()
                    }
                }
                for (y, t) in rails {
                    for (k, v) in [(1.0, 0.45), (0.7, 0.64), (0.4, 0.82)] as [(CGFloat, CGFloat)] {
                        c.setFillColor(gray: v, alpha: 1)
                        c.fill(CGRect(x: x0, y: y - t / 2 - t * k / 2, width: CGFloat(W) + 40, height: t * k))
                    }
                }
                if wide {
                    for (d, v) in [(-30, 0.46), (-22, 0.66), (-13, 0.80), (-5, 0.58)] as [(CGFloat, CGFloat)] { cut(c, v, d) }
                    cut(c, 0.22, 0)
                    for a in arches {
                        for (p, w) in bars(a) {
                            for (k, v) in [(1.0, 0.40), (0.55, 0.58)] as [(CGFloat, CGFloat)] {
                                c.addPath(p)
                                c.setStrokeColor(gray: v, alpha: 1)
                                c.setLineWidth(w * k)
                                c.strokePath()
                            }
                        }
                    }
                } else {
                    c.setFillColor(gray: 0.52, alpha: 1)
                    c.fill(CGRect(x: -40, y: 120, width: 362, height: 1660))
                }
                for r in panes {
                    c.setFillColor(gray: 0.34, alpha: 1)
                    c.fill(r.insetBy(dx: -4, dy: -4))
                    c.setFillColor(gray: 0.20, alpha: 1)
                    c.fill(r)
                }
            }, blur: 1.7)
        var out = [UInt8](repeating: 255, count: W * H * 4)
        let d = hi.dataProvider!.data! as Data
        let bpr = hi.bytesPerRow
        d.withUnsafeBytes { (p: UnsafeRawBufferPointer) in
            let b = p.bindMemory(to: UInt8.self)
            for y in 0..<H {
                let y0 = max(0, y - 1) * bpr
                let y1 = min(H - 1, y + 1) * bpr
                let yy = y * bpr
                for x in 0..<W {
                    let dx = (Float(b[yy + min(W - 1, x + 1)]) - Float(b[yy + max(0, x - 1)])) / 255 * 7.5
                    let dy = (Float(b[y1 + x]) - Float(b[y0 + x])) / 255 * 7.5
                    let l = 1 / (dx * dx + dy * dy + 1).squareRoot()
                    let i = (y * W + x) * 4
                    out[i] = UInt8(max(0, min(255, (-dx * l * 0.5 + 0.5) * 255)))
                    out[i + 1] = UInt8(max(0, min(255, (dy * l * 0.5 + 0.5) * 255)))
                    out[i + 2] = UInt8(max(0, min(255, (l * 0.5 + 0.5) * 255)))
                }
            }
        }
        let bump = CGImage(
            width: W, height: H, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: W * 4, space: CGColorSpace(name: CGColorSpace.linearSRGB)!,
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: CGDataProvider(data: Data(out) as CFData)!,
            decode: nil, shouldInterpolate: true, intent: .defaultIntent)!
        let sky = one(
            { c in
                c.setFillColor(gray: 0, alpha: 1)
                c.fill(CGRect(x: 0, y: 0, width: W, height: H))
                c.setFillColor(gray: 1, alpha: 1)
                for r in panes { c.fill(r) }
                for (k, a) in arches.enumerated() {
                    outside(c, hole(a, 0), a, k)
                    for (p, w) in bars(a) {
                        c.addPath(p)
                        c.setStrokeColor(gray: 0, alpha: 1)
                        c.setLineWidth(w + 5)
                        c.strokePath()
                    }
                }
                guard !wide else { return }
                // 阳台的铁花
                c.saveGState()
                for r in panes where r.minY < 400 {
                    c.clip(to: r.insetBy(dx: -200, dy: 0))
                    break
                }
                c.setStrokeColor(gray: 0.45, alpha: 1)
                c.setLineWidth(5)
                c.move(to: CGPoint(x: -20, y: 560))
                c.addLine(to: CGPoint(x: 320, y: 560))
                c.strokePath()
                c.setLineWidth(3.4)
                for k in 0..<5 {
                    let x = CGFloat(k) * 64 - 4
                    c.addEllipse(in: CGRect(x: x, y: 470, width: 46, height: 84))
                    c.move(to: CGPoint(x: x + 23, y: 330))
                    c.addLine(to: CGPoint(x: x + 23, y: 470))
                }
                c.strokePath()
                c.restoreGState()
            }, blur: 2.2)
        /// 窗外：远处一排屋顶和烟囱（只比天暗一点点），跟前阳台的铁花
        func outside(_ c: CGContext, _ h: CGPath, _ a: CGRect, _ k: Int) {
            c.saveGState()
            c.addPath(h)
            c.clip()
            c.setFillColor(gray: 1, alpha: 1)
            c.fill(h.boundingBox)
            // 远处的屋顶：连成一线，高高低低几座，只比天淡淡暗一层
            let q = CGMutablePath()
            var x = a.minX - 30
            var i = 0
            q.move(to: CGPoint(x: x, y: a.minY))
            while x < a.maxX + 30 {
                let n = k * 91 + i * 7
                let w = 44 + 70 * seededRandom(n)
                let y = a.minY + 236 + 54 * seededRandom(n + 1)
                let t = 12 + 22 * seededRandom(n + 2)
                q.addLine(to: CGPoint(x: x, y: y))
                q.addLine(to: CGPoint(x: x + w * 0.10, y: y + t))
                q.addLine(to: CGPoint(x: x + w * 0.90, y: y + t))
                q.addLine(to: CGPoint(x: x + w, y: y))
                x += w
                i += 1
            }
            q.addLine(to: CGPoint(x: x, y: a.minY))
            q.closeSubpath()
            c.addPath(q)
            c.setFillColor(gray: 0.925, alpha: 1)
            c.fillPath()
            x = a.minX
            i = 0
            while x < a.maxX {
                let n = k * 37 + i * 5
                c.fill(CGRect(x: x + 40 * seededRandom(n), y: a.minY + 230, width: 8, height: 78 + 34 * seededRandom(n + 1)))
                x += 62 + 50 * seededRandom(n + 2)
                i += 1
            }
            c.setStrokeColor(gray: 0.42, alpha: 1)
            c.setLineWidth(5)
            for y in [a.minY + 214, a.minY + 26] {
                c.move(to: CGPoint(x: a.minX, y: y))
                c.addLine(to: CGPoint(x: a.maxX, y: y))
            }
            c.strokePath()
            c.setLineWidth(3)
            let n = 7
            let st = a.width / CGFloat(n)
            for i in 0..<n {
                let x = a.minX + st * (CGFloat(i) + 0.5)
                let y = a.minY + 120
                c.addEllipse(in: CGRect(x: x - st * 0.30, y: y - 62, width: st * 0.60, height: 124))
                c.addEllipse(in: CGRect(x: x - st * 0.13, y: y - 24, width: st * 0.26, height: 48))
                c.move(to: CGPoint(x: x, y: a.minY + 26))
                c.addLine(to: CGPoint(x: x, y: y - 62))
                c.move(to: CGPoint(x: x, y: y + 62))
                c.addLine(to: CGPoint(x: x, y: a.minY + 214))
                c.move(to: CGPoint(x: x + st / 2, y: a.minY + 26))
                c.addLine(to: CGPoint(x: x + st / 2, y: a.minY + 214))
            }
            c.strokePath()
            c.restoreGState()
        }
        // 底色：近白，线脚根上各有一点点暗（两边一样，不认光从哪来）
        let base = one(
            { c in
                c.setFillColor(gray: 0.985, alpha: 1)
                c.fill(CGRect(x: 0, y: 0, width: W, height: H))
                for (r, t, e) in moulds {
                    c.addPath(frame(r, e))
                    c.setStrokeColor(gray: 0.90, alpha: 1)
                    c.setLineWidth(t + 10)
                    c.strokePath()
                    c.addPath(frame(r, e))
                    c.setStrokeColor(gray: 0.99, alpha: 1)
                    c.setLineWidth(t - 2)
                    c.strokePath()
                }
                for (y, t) in rails {
                    c.setFillColor(gray: 0.89, alpha: 1)
                    c.fill(CGRect(x: x0, y: y - t - 8, width: CGFloat(W) + 40, height: t + 12))
                    c.setFillColor(gray: 0.99, alpha: 1)
                    c.fill(CGRect(x: x0, y: y - t, width: CGFloat(W) + 40, height: t))
                }
                if wide {
                    cut(c, 0.90, -36)
                    cut(c, 0.99, -29)
                    cut(c, 0.02, 4)
                    for a in arches {
                        for (p, w) in bars(a) {
                            c.addPath(p)
                            c.setStrokeColor(gray: 0.985, alpha: 1)
                            c.setLineWidth(w + 8)
                            c.strokePath()
                        }
                    }
                }
                for r in panes {
                    c.setFillColor(gray: 0.02, alpha: 1)
                    c.fill(r.insetBy(dx: 6, dy: 6))
                }
            }, blur: 2.4)
        func rgba(_ im: CGImage) -> CGImage {
            let c = ctx(W, H)
            c.draw(im, in: CGRect(x: 0, y: 0, width: W, height: H))
            return c.makeImage()!
        }  // 有的显卡不认单色图
        return Wall(base: rgba(base), bump: bump, sky: rgba(sky))
    }
    /// 招牌上的字
    static func sign(_ t: String, gold: Bool) -> CGImage {
        let W = 1560
        let H = 240
        let c = ctx(W, H)
        let col = gold ? CGColor(srgbRed: 0.86, green: 0.76, blue: 0.55, alpha: 1) : CGColor(srgbRed: 0.17, green: 0.19, blue: 0.20, alpha: 1)
        let f = RackFonts.current.title(118)
        line(c, t, f, col, x: CGFloat(W) / 2, y: 82, align: 0.5, kern: 9)
        c.setStrokeColor(col.copy(alpha: 0.75)!)
        c.setLineWidth(4)
        c.stroke(CGRect(x: 8, y: 8, width: W - 16, height: H - 16))
        return c.makeImage()!
    }
    /// 前挡板上的小标签：地名、年份
    static func tag(_ d: RackCard) -> CGImage {
        let W = 1060
        let H = 135
        let c = ctx(W, H)
        let r = CGRect(x: 3, y: 3, width: W - 6, height: H - 6)
        c.addPath(CGPath(roundedRect: r, cornerWidth: 22, cornerHeight: 22, transform: nil))
        c.setFillColor(g(0.995))
        c.fillPath()
        c.addPath(CGPath(roundedRect: r.insetBy(dx: 5, dy: 5), cornerWidth: 18, cornerHeight: 18, transform: nil))
        c.setStrokeColor(gold)
        c.setLineWidth(4)
        c.strokePath()
        let yr = d.year.map { RackText.current.shortYear($0) } ?? ""
        let yw = yr.isEmpty ? 0 : CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(attr(yr, song(52), soft)), nil, nil, nil)) + 34
        var z: CGFloat = 60
        while z > 38,
            CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(attr(d.place, song(z), ink)), nil, nil, nil)) > CGFloat(W) - 84 - yw
        { z -= 2 }
        line(c, d.place, song(z), ink, x: 42, y: 67 - z * 0.36)
        line(c, yr, song(52), soft, x: CGFloat(W) - 42, y: 48, align: 1)
        return c.makeImage()!
    }
    static let gold = CGColor(srgbRed: 0.80, green: 0.68, blue: 0.47, alpha: 1)
    /// 白瓷椭圆牌：一圈细金，里头再一圈更细的
    static func plaque(_ t: String) -> CGImage {
        let W = 1488
        let H = 372
        let c = ctx(W, H)
        let r = CGRect(x: 10, y: 10, width: W - 20, height: H - 20)
        c.setFillColor(g(1))
        c.fillEllipse(in: r)
        c.setStrokeColor(gold)
        c.setLineWidth(13)
        c.strokeEllipse(in: r.insetBy(dx: 7, dy: 7))
        c.setLineWidth(3)
        c.strokeEllipse(in: r.insetBy(dx: 30, dy: 26))
        let f = RackFonts.current.title(132)
        line(c, t, f, CGColor(srgbRed: 0.20, green: 0.21, blue: 0.24, alpha: 1), x: CGFloat(W) / 2, y: 143, align: 0.5, kern: 5)
        return c.makeImage()!
    }
    /// 白大理石：底子近白，几道很淡的灰金纹
    static func marble() -> CGImage {
        let S = 1024
        let c = ctx(S, S)
        c.setFillColor(CGColor(srgbRed: 0.985, green: 0.983, blue: 0.978, alpha: 1))
        c.fill(CGRect(x: 0, y: 0, width: S, height: S))
        for k in 0..<13 {
            let q = k * 17
            var p = CGPoint(x: CGFloat(S) * seededRandom(q), y: -20)
            var a = 0.9 + 0.9 * seededRandom(q + 1)
            let m = CGMutablePath()
            m.move(to: p)
            for i in 0..<60 {
                a += (seededRandom(q * 61 + i) - 0.5) * 0.55
                a = min(2.3, max(0.5, a))
                p.x += cos(a) * 24
                p.y += sin(a) * 24
                m.addLine(to: p)
            }
            let warm = k % 3 == 0
            for (w, o) in [(16, 0.05), (6, 0.09), (1.6, 0.22)] as [(CGFloat, CGFloat)] {
                c.addPath(m)
                c.setStrokeColor(
                    warm ? CGColor(srgbRed: 0.74, green: 0.65, blue: 0.50, alpha: o) : CGColor(srgbRed: 0.55, green: 0.58, blue: 0.62, alpha: o))
                c.setLineWidth(w * (0.6 + seededRandom(q + 3)))
                c.setLineJoin(.round)
                c.strokePath()
            }
        }
        return c.makeImage()!
    }
    /// 图还没下来的那张：先是一张白卡
    static func blank(_ w: Int) -> CGImage {
        let c = ctx(w, w * 2 / 3)
        c.setFillColor(g(0.985))
        c.fill(CGRect(x: 0, y: 0, width: w, height: w * 2 / 3))
        c.setFillColor(CGColor(srgbRed: 0.935, green: 0.945, blue: 0.965, alpha: 1))
        let b = CGFloat(w) * 0.032
        c.fill(CGRect(x: b, y: b, width: CGFloat(w) - 2 * b, height: CGFloat(w) * 2 / 3 - 2 * b))
        return c.makeImage()!
    }
    /// 一块矩形的软影子
    static func softShadow() -> CGImage {
        let W = 340
        let H = 256
        let c = ctx(W, H)
        let r = CGRect(x: 50, y: 50, width: 240, height: 156)
        c.setShadow(offset: CGSize(width: 0, height: 1000), blur: 44, color: CGColor(srgbRed: 0.12, green: 0.13, blue: 0.18, alpha: 0.62))
        c.setFillColor(g(0))
        c.fill(r.offsetBy(dx: 0, dy: -1000))
        return c.makeImage()!
    }
    /// 正面：画外面留一圈窄白边
    static func front(_ u: URL, w: Int) -> CGImage? {
        guard let im = load(u, max: w) else { return nil }
        let W = CGFloat(w)
        let H = (W / 1.5).rounded()
        let c = ctx(w, Int(H))
        c.interpolationQuality = .high
        c.setFillColor(CGColor(srgbRed: 0.99, green: 0.99, blue: 0.985, alpha: 1))
        c.fill(CGRect(x: 0, y: 0, width: W, height: H))
        let m = W * 0.026
        let r = CGRect(x: m, y: m, width: W - 2 * m, height: H - 2 * m)
        c.saveGState()
        c.clip(to: r)
        let k: CGFloat = 1.035
        let iw = r.width * k
        let ih = iw / 1.5
        c.draw(im, in: CGRect(x: r.midX - iw / 2, y: r.midY - ih / 2, width: iw, height: ih))
        c.restoreGState()
        return c.makeImage()
    }

    // MARK: 背面

    static let ink = CGColor(srgbRed: 0.15, green: 0.16, blue: 0.19, alpha: 1), soft = CGColor(srgbRed: 0.15, green: 0.16, blue: 0.19, alpha: 0.56),
        hair = CGColor(srgbRed: 0.15, green: 0.16, blue: 0.19, alpha: 0.2)
    static func song(_ s: CGFloat) -> CTFont { RackFonts.current.text(s) }
    static func attr(_ s: String, _ f: CTFont, _ c: CGColor, kern: CGFloat = 0, para: CTParagraphStyle? = nil) -> NSAttributedString {
        var a: [NSAttributedString.Key: Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): f, NSAttributedString.Key(kCTForegroundColorAttributeName as String): c,
        ]
        if kern != 0 { a[NSAttributedString.Key(kCTKernAttributeName as String)] = kern }
        if let p = para { a[NSAttributedString.Key(kCTParagraphStyleAttributeName as String)] = p }
        return NSAttributedString(string: s, attributes: a)
    }
    static func line(_ c: CGContext, _ s: String, _ f: CTFont, _ col: CGColor, x: CGFloat, y: CGFloat, align: CGFloat = 0, kern: CGFloat = 0) {
        let l = CTLineCreateWithAttributedString(attr(s, f, col, kern: kern))
        let w = CGFloat(CTLineGetTypographicBounds(l, nil, nil, nil)) - kern
        c.textPosition = CGPoint(x: x - w * align, y: y)
        CTLineDraw(l, c)
    }
    /// 一圈字：沿圆弧排，a0 是中间那个字的方向
    static func arc(
        _ c: CGContext, _ s: String, _ f: CTFont, _ col: CGColor, center: CGPoint, r: CGFloat, kern: CGFloat, maxSweep: CGFloat,
        mid: CGFloat = .pi / 2
    ) {
        let g = s.map { (String($0), CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(attr(String($0), f, col)), nil, nil, nil))) }
        var sweep = g.reduce(0) { $0 + $1.1 + kern } / r
        let k = min(1, maxSweep / sweep)
        sweep *= k
        var a = mid + sweep / 2
        for (ch, w) in g {
            let st = (w + kern) / r * k
            a -= st / 2
            c.saveGState()
            c.translateBy(x: center.x + r * cos(a), y: center.y + r * sin(a))
            c.rotate(by: a - .pi / 2)
            c.scaleBy(x: k < 1 ? max(0.8, k) : 1, y: 1)
            c.textPosition = CGPoint(x: -w / 2, y: 0)
            CTLineDraw(CTLineCreateWithAttributedString(attr(ch, f, col)), c)
            c.restoreGState()
            a -= st / 2
        }
    }

    /// 背面：左边寄信人写的话，中间一根细线，右边邮票、邮戳、收信人。四边留白一样，左右两块的底线对齐
    static func back(_ d: RackCard, stamp: URL?, w: Int) -> CGImage {
        let W: CGFloat = 1536
        let H: CGFloat = 1024
        let k = CGFloat(w) / W
        let c = ctx(w, Int((H * k).rounded()))
        c.scaleBy(x: k, y: k)
        c.interpolationQuality = .high
        c.setFillColor(CGColor(srgbRed: 0.988, green: 0.987, blue: 0.982, alpha: 1))
        c.fill(CGRect(x: 0, y: 0, width: W, height: H))
        let M: CGFloat = 92
        let mid: CGFloat = 900
        c.setStrokeColor(hair)
        c.setLineWidth(2)
        c.move(to: CGPoint(x: mid, y: M))
        c.addLine(to: CGPoint(x: mid, y: H - M))
        c.strokePath()
        // 左：话
        var size: CGFloat = 49
        let box = CGRect(x: M, y: M, width: mid - 64 - M, height: H - 2 * M + 9)
        var fr: CTFrame!
        while true {
            var sp = size * 0.82
            var al = CTTextAlignment.justified
            let st = withUnsafePointer(to: &sp) { a in
                withUnsafePointer(to: &al) { b in
                    CTParagraphStyleCreate(
                        [
                            CTParagraphStyleSetting(spec: .lineSpacingAdjustment, valueSize: MemoryLayout<CGFloat>.size, value: a),
                            CTParagraphStyleSetting(spec: .alignment, valueSize: MemoryLayout<CTTextAlignment>.size, value: b),
                        ], 2)
                }
            }
            let s = CTFramesetterCreateWithAttributedString(attr(d.back, song(size), ink, para: st))
            let need = CTFramesetterSuggestFrameSizeWithConstraints(s, CFRange(), nil, CGSize(width: box.width, height: 9999), nil)
            if need.height <= box.height - 100 || size < 32 {
                fr = CTFramesetterCreateFrame(s, CFRange(), CGPath(rect: box, transform: nil), nil)
                break
            }
            size -= 1.5
        }
        CTFrameDraw(fr, c)
        line(c, RackText.signature(d.frm), song(36), soft, x: mid - 64, y: M + 20, align: 1)
        // 右上：邮票（齿孔边）
        let sw: CGFloat = 218
        let sh = sw * 1.5
        let sx = W - M - sw
        let sy = H - M - sh
        let pad: CGFloat = 15
        if let im = stamp.flatMap({ load($0, max: Int(700 * max(0.4, k))) }) {
            let o = CGRect(x: sx, y: sy, width: sw, height: sh)
            c.saveGState()
            c.setShadow(offset: CGSize(width: 0, height: -2 * k), blur: 7 * k, color: CGColor(srgbRed: 0.1, green: 0.1, blue: 0.15, alpha: 0.28))
            c.beginTransparencyLayer(auxiliaryInfo: nil)
            c.setFillColor(g(1))
            c.fill(o)
            c.setBlendMode(.clear)
            let nx = 11
            let ny = 16
            let rr: CGFloat = 5.6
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
            c.draw(im, in: o.insetBy(dx: pad, dy: pad))
        }
        // 邮戳：两圈细线，外圈字、当中年月，压住邮票一角
        let bits = d.mark.split(separator: "｜", omittingEmptySubsequences: false).map(String.init)
        let o = CGPoint(x: sx - 70, y: sy + 58)
        let R: CGFloat = 122
        c.saveGState()
        c.setBlendMode(.multiply)
        let pm = CGColor(srgbRed: 0.13, green: 0.16, blue: 0.26, alpha: 0.78)
        c.setStrokeColor(pm)
        c.setLineWidth(3.2)
        c.strokeEllipse(in: CGRect(x: o.x - R, y: o.y - R, width: 2 * R, height: 2 * R))
        c.setLineWidth(2)
        c.strokeEllipse(in: CGRect(x: o.x - R + 42, y: o.y - R + 42, width: 2 * R - 84, height: 2 * R - 84))
        arc(c, bits.first ?? "", song(26), pm, center: o, r: R - 31, kern: 4, maxSweep: 5.2, mid: 2.25)
        if bits.count > 1 {
            let l = bits[1]
            var fs: CGFloat = 30
            while fs > 14, CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(attr(l, song(fs), pm)), nil, nil, nil)) > 128 {
                fs -= 1
            }
            line(c, l, song(fs), pm, x: o.x, y: o.y - fs * 0.36, align: 0.5)
        }
        c.restoreGState()
        // 右下：收信人、地方、年份，各压一根细线，底线跟左边落款齐
        let x0 = mid + 64
        let x1 = W - M
        var y = M + 20
        func wide(_ s: String, _ z: CGFloat) -> CGFloat {
            CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(attr(s, song(z), ink)), nil, nil, nil))
        }
        let when = d.year.map { RackText.current.year($0) } ?? (d.era.split(separator: " ").first.map(String.init) ?? "")
        let who = d.to
        // 地名一行放得下就一行，放不下在「·」那里折成两行，不缩字
        let place = wide(d.place, 35) <= x1 - x0 ? [d.place] : d.place.components(separatedBy: " · ").reversed()
        for (s, z, col) in [(when, 32, soft)] + place.map({ ($0, 35, ink) }) + [(who, 46, ink)] as [(String, CGFloat, CGColor)] {
            line(c, s, song(min(z, z * (x1 - x0) / max(1, wide(s, z)))), col, x: x0, y: y)
            c.setStrokeColor(hair)
            c.setLineWidth(2)
            c.move(to: CGPoint(x: x0, y: y - 20))
            c.addLine(to: CGPoint(x: x1, y: y - 20))
            c.strokePath()
            y += 84
        }
        return c.makeImage()!
    }
}
