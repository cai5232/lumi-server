import CryptoKit
import Foundation

/// 夹在页面和 `PostcardSource` 中间：单子和图都存一份在缓存里，下回点开先拿它露面，再悄悄换新的。
/// Sits between the page and the source. The list and the pictures are cached, so the next visit shows up at once and refreshes quietly.
final class LetterStore: @unchecked Sendable {
    let source: any PostcardSource, dir: URL
    var land: URL { Bundle.module.url(forResource: "land", withExtension: "json")! }
    private var listURL: URL { dir.appendingPathComponent("list.json") }

    init(_ s: any PostcardSource, cache: String) {
        source = s
        dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("PostcardsOutOfTime", isDirectory: true)
            .appendingPathComponent(Self.name(cache), isDirectory: true)
        try? FileManager.default.createDirectory(at: dir.appendingPathComponent("files"), withIntermediateDirectories: true)
    }
    private static func name(_ s: String) -> String { SHA256.hash(data: Data(s.utf8)).prefix(12).map { String(format: "%02x", $0) }.joined() }
    /// JSON 里的路径 → 本机上的文件；还没下来给 nil / Path from the JSON → local file, or nil if it is not here yet.
    static func local(_ dir: URL, _ path: String?) -> URL? {
        guard let path, !path.isEmpty else { return nil }
        let u = spot(dir, path)
        return FileManager.default.fileExists(atPath: u.path) ? u : nil
    }
    private static func spot(_ dir: URL, _ path: String) -> URL {
        let e = (path as NSString).pathExtension.lowercased().filter { $0.isLetter || $0.isNumber }
        return dir.appendingPathComponent("files/" + name(path) + (e.isEmpty ? "" : "." + e.prefix(5)))
    }

    func cached() -> LetterBox? { (try? Data(contentsOf: listURL)).flatMap { try? JSONDecoder().decode(LetterBox.self, from: $0) } }
    func load() async throws -> LetterBox {
        let b = try await source.box()
        if let d = try? JSONEncoder().encode(b) { try? d.write(to: listURL, options: .atomic) }
        return b
    }
    func full(_ id: String) async throws -> Letter { try await source.letter(id) }
    func open(_ id: String) async throws -> Letter { try await source.open(id) }
    func air() async -> Weather? { await source.weather() }
    /// 缺的图一次六张地拿 / Fetch what is missing, six at a time.
    func fetch(_ paths: [String]) async {
        let need = paths.filter { !$0.isEmpty && Self.local(dir, $0) == nil }
        guard !need.isEmpty else { return }
        await withTaskGroup(of: Void.self) { g in
            var it = need.makeIterator()
            for _ in 0..<6 { if let p = it.next() { g.addTask { _ = await self.file(p) } } }
            while await g.next() != nil { if let p = it.next() { g.addTask { _ = await self.file(p) } } }
        }
    }
    func file(_ path: String) async -> URL? {
        if path.isEmpty { return nil }
        if let u = Self.local(dir, path) { return u }
        do {
            let d = try await source.asset(path)
            let u = Self.spot(dir, path)
            try d.write(to: u, options: .atomic)
            return u
        } catch {
            NSLog("PostcardsOutOfTime: could not load %@: %@", path, error.localizedDescription)
            return nil
        }
    }
}
