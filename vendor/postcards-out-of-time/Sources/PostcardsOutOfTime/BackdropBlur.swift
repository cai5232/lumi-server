import Metal
import MetalPerformanceShaders
import SceneKit

/// 架子拍一张、虚两档。整件事都排给显卡，主线程只花编命令那一两毫秒
final class BackdropBlur {
    private let dev: MTLDevice, r: SCNRenderer, eye = SCNNode()
    private var soft: [MPSImageGaussianBlur] = [], base: MTLTexture?, depth: MTLTexture?, out: [MTLTexture] = []
    init(_ d: MTLDevice, scene: SCNScene) {
        dev = d
        r = SCNRenderer(device: d, options: nil)
        r.scene = scene
        r.autoenablesDefaultLighting = false
    }
    private func tex(_ f: MTLPixelFormat, _ w: Int, _ h: Int, _ u: MTLTextureUsage) -> MTLTexture? {
        let t = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: f, width: w, height: h, mipmapped: false)
        t.usage = u
        t.storageMode = .private
        return dev.makeTexture(descriptor: t)
    }
    func shoot(_ q: MTLCommandQueue, cam: SCNNode, size: CGSize) -> [MTLTexture]? {
        let w = Int(size.width)
        let h = Int(size.height)
        guard w > 8, h > 8 else { return nil }
        if base?.width != w || base?.height != h {
            base = tex(.bgra8Unorm_srgb, w, h, [.renderTarget, .shaderRead])
            depth = tex(.depth32Float, w, h, .renderTarget)
            out = (0..<2).compactMap { _ in tex(.rgba16Float, w, h, [.shaderRead, .shaderWrite]) }
            soft = [Float(2.2), 6.5].map {
                let g = MPSImageGaussianBlur(device: dev, sigma: $0 * Float(w) / 402)
                g.edgeMode = .clamp
                return g
            }
        }
        guard let base, let depth, out.count == 2, let cb = q.makeCommandBuffer() else { return nil }
        let c = cam.camera!.copy() as! SCNCamera
        c.categoryBitMask = 1 | 2 | 4
        eye.camera = c
        eye.simdTransform = cam.simdWorldTransform
        r.pointOfView = eye
        let p = MTLRenderPassDescriptor()
        p.colorAttachments[0].texture = base
        p.colorAttachments[0].loadAction = .clear
        p.colorAttachments[0].storeAction = .store
        p.colorAttachments[0].clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 1)
        p.depthAttachment.texture = depth
        p.depthAttachment.loadAction = .clear
        p.depthAttachment.clearDepth = 1
        p.depthAttachment.storeAction = .dontCare
        SCNTransaction.flush()  // 刚改的「手里那张不画」要先落到场景里
        r.render(withViewport: CGRect(x: 0, y: 0, width: w, height: h), commandBuffer: cb, passDescriptor: p)
        for (k, g) in soft.enumerated() { g.encode(commandBuffer: cb, sourceTexture: base, destinationTexture: out[k]) }
        cb.commit()
        return out
    }
}
