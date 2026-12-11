import AVFoundation
import UIKit
import WebKit

/// 随信的歌，和拆封口那一下的声音。默认不自己出声
@MainActor
final class LetterSound {
    private var p: AVAudioPlayer?, fade: Timer?
    private(set) var id = ""
    var auto = false, onState: ((Bool) -> Void)?
    var playing: Bool { p?.isPlaying ?? false }
    private struct Box: @unchecked Sendable { var p: AVAudioPlayer? }
    /// 打开和预读在后台做（主线程上做会顿小半秒）
    func ready(_ u: URL?, id i: String) async {
        guard i != id else { return }
        stop()
        id = i
        guard let u else { return }
        let b = await Task.detached(priority: .utility) { () -> Box in
            let q = try? AVAudioPlayer(contentsOf: u)
            q?.numberOfLoops = -1
            q?.volume = 0
            q?.prepareToPlay()
            return Box(p: q)
        }.value
        guard id == i else { return }
        p = b.p
    }
    /// 读信时自己响：hold 让正在放的别的声音先停，free 让它接着放
    var hold: (() -> Void)?, free: (() -> Void)?
    private var held = false
    func start() {
        #if targetEnvironment(simulator)
            return  // 模拟器里不自己出声
        #else
            guard auto, let p, !p.isPlaying else { return }
            toggle()
        #endif
    }
    func toggle() {
        guard let p else { return }
        if p.isPlaying {
            p.pause()
        } else {
            if !held {
                held = true
                hold?()
            }
            try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
            p.play()
            p.setVolume(0.85, fadeDuration: 1.6)
        }
        onState?(p.isPlaying)
    }
    func stop() {
        p?.setVolume(0, fadeDuration: 0.25)
        let q = p
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { q?.stop() }
        p = nil
        id = ""
        if held {
            held = false
            free?()
        }
        onState?(false)
    }

    /// 裂蜡：一声轻的脆响跟一点纸的沙沙；封签：慢一点的撕纸。现合成，不用文件
    private var fx: AVAudioPlayer?
    func crack(_ chop: Bool) {
        #if targetEnvironment(simulator) || targetEnvironment(macCatalyst)
            return  // 桌面上和模拟器里不自己出声
        #else
            tear(chop)
        #endif
    }
    private func tear(_ chop: Bool) {
        let sr = 44100.0
        let n = Int(sr * 0.5)
        var x = [Float](repeating: 0, count: n)
        var lp: Float = 0
        var hp: Float = 0
        var pv: Float = 0
        for i in 0..<n {
            let t = Double(i) / sr
            let w = Float.random(in: -1...1)
            lp += 0.55 * (w - lp)
            hp = 0.90 * (hp + lp - pv)
            pv = lp
            let click = chop ? 0 : 0.30 * exp(-t * 130) + (t > 0.02 ? 0.12 * exp(-(t - 0.02) * 190) : 0)
            let body = chop ? 0 : 0.10 * exp(-t * 48) * sin(2 * .pi * 118 * t)
            let rs = max(0, sin(.pi * min(1, t / 0.42))) * (chop ? 0.10 + (Int(t * 42) % 2 == 0 ? 0.07 : 0) : 0.045) * (0.6 + 0.4 * sin(t * 190))
            x[i] = hp * Float(click + rs) * 1.6 + Float(body)
        }
        var d = Data()
        func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        func u16(_ v: UInt16) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append("RIFF".data(using: .ascii)!)
        u32(UInt32(36 + n * 2))
        d.append("WAVEfmt ".data(using: .ascii)!)
        u32(16)
        u16(1)
        u16(1)
        u32(44100)
        u32(88200)
        u16(2)
        u16(16)
        d.append("data".data(using: .ascii)!)
        u32(UInt32(n * 2))
        for v in x { u16(UInt16(bitPattern: Int16(max(-1, min(1, v)) * 32000))) }
        fx = try? AVAudioPlayer(data: d)
        fx?.play()
    }
}

/// 随信的小图可以是 SVG，借网页那层画成位图
@MainActor
enum SVGRaster {
    private static var keep: [String: UIImage] = [:], web: WKWebView?, line: Task<UIImage?, Never>?
    /// 网页那层头一回起来要小半秒：页面亮了以后闲着时先起好
    static func warm(_ host: UIView) {
        guard web == nil else { return }
        let w = WKWebView(frame: CGRect(x: -400, y: 0, width: 200, height: 200))
        w.isOpaque = false
        w.backgroundColor = .clear
        w.scrollView.backgroundColor = .clear
        w.isUserInteractionEnabled = false
        host.insertSubview(w, at: 0)
        web = w
        w.loadHTMLString("<body></body>", baseURL: nil)
    }
    static func image(_ s: String, in host: UIView) async -> UIImage? {
        if let k = keep[s] { return k }
        let before = line
        let t = Task { () -> UIImage? in
            _ = await before?.value
            return await draw(s, in: host)
        }
        line = t
        return await t.value
    }
    private static func draw(_ s: String, in host: UIView) async -> UIImage? {
        if let k = keep[s] { return k }
        warm(host)
        guard let w = web else { return nil }
        if w.window == nil { host.insertSubview(w, at: 0) }
        w.loadHTMLString(
            "<meta name=viewport content='width=200'><style>svg{width:200px;height:200px}</style><body style='margin:0;background:transparent'>" + s,
            baseURL: nil)
        try? await Task.sleep(for: .milliseconds(40))
        for _ in 0..<30 {
            try? await Task.sleep(for: .milliseconds(60))
            if !w.isLoading { break }
        }
        try? await Task.sleep(for: .milliseconds(80))
        let im = try? await w.takeSnapshot(configuration: nil)
        if let im { keep[s] = im }
        return im
    }
}
