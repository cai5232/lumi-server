import Foundation

/// 接自己的后端，写这几样就行 / Implement this to plug in your own backend.
///
/// 图和声音在 JSON 里写成什么路径，`asset(_:)` 就会原样收到什么路径。下过的会存在本机，不会重复来要。
/// Whatever path you put in the JSON is handed back to `asset(_:)` unchanged. Files are cached on disk and asked for once.
public protocol PostcardSource: Sendable {
    /// 单子：所有的信，和走过的地方 / All the letters, and the places they came from.
    func box() async throws -> LetterBox
    /// 拆过的一封 / A letter that is already open.
    func letter(_ id: String) async throws -> Letter
    /// 头一回拆：把它记成拆过，再给全文 / Opening for the first time: mark it opened and return it.
    func open(_ id: String) async throws -> Letter
    /// 图或声音 / A picture or a sound.
    func asset(_ path: String) async throws -> Data
    /// 外面的天气，问不到给 nil / The weather outside, or nil.
    func weather() async -> Weather?
}
extension PostcardSource { public func weather() async -> Weather? { nil } }

/// 最省事的后端：四个网址。server/ 里有一份一百来行的样例。
/// The simplest backend: four URLs. See server/ for a sample in about a hundred lines.
///
///     GET  /box                  → LetterBox
///     GET  /letters/{id}         → Letter
///     POST /letters/{id}/open    → Letter
///     GET  /assets/{path}        → bytes
///     GET  /weather              → {"code": 61, "cloud": 90}   (可以没有 / optional)
public struct HTTPPostcardSource: PostcardSource {
    public var base: URL, headers: [String: String]
    public init(base: URL, headers: [String: String] = [:]) {
        self.base = base
        self.headers = headers
    }
    private func ask(_ path: String, post: Bool = false) async throws -> Data {
        var r = URLRequest(url: base.appendingPathComponent(path))
        r.httpMethod = post ? "POST" : "GET"
        r.timeoutInterval = 30
        for (k, v) in headers { r.setValue(v, forHTTPHeaderField: k) }
        let (d, resp) = try await URLSession.shared.data(for: r)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        if code == 401 || code == 403 { throw SignInRequired() }
        guard code == 200 else { throw URLError(.badServerResponse) }
        return d
    }
    public func box() async throws -> LetterBox { try JSONDecoder().decode(LetterBox.self, from: await ask("box")) }
    public func letter(_ id: String) async throws -> Letter { try JSONDecoder().decode(Letter.self, from: await ask("letters/\(id)")) }
    public func open(_ id: String) async throws -> Letter { try JSONDecoder().decode(Letter.self, from: await ask("letters/\(id)/open", post: true)) }
    public func asset(_ path: String) async throws -> Data { try await ask("assets/\(path)") }
    private struct Sky: Decodable { var code: Int?, cloud: Double? }
    public func weather() async -> Weather? {
        guard let d = try? await ask("weather"), let s = try? JSONDecoder().decode(Sky.self, from: d) else { return nil }
        return Weather(code: s.code, cloud: s.cloud)
    }
}

/// 从一个文件夹读：mailbox.json + 图。拆了哪几封只记在内存里，适合演示和离线 / Reads a folder. Good for demos; opened letters are only remembered in memory.
///
/// mailbox.json: `{"letters": [...], "foot": [...], "full": {"<id>": {...}}}`
public actor FolderPostcardSource: PostcardSource {
    private struct File: Decodable { var now: Double?, letters: [LetterSummary], foot: [Footprint], full: [String: Letter] }
    private let dir: URL, sky: Weather?
    private var file: File
    public init(folder: URL, name: String = "mailbox.json", weather: Weather? = nil) throws {
        dir = folder
        sky = weather
        var f = try JSONDecoder().decode(File.self, from: Data(contentsOf: folder.appendingPathComponent(name)))
        // 写了 now 就把所有日子一起挪到今天，演示永远是新的 / With a "now" in the file every date moves along, so the demo never gets old.
        if let n = f.now {
            let d = (Date().timeIntervalSince1970 * 1000 - n).rounded()
            for i in f.letters.indices {
                f.letters[i].sent += d
                f.letters[i].arrive += d
            }
            for k in f.full.keys {
                f.full[k]!.sent += d
                f.full[k]!.arrive += d
            }
        }
        file = f
    }
    /// 没拆的那几站先不上地图 / Places of unopened letters stay off the map.
    public func box() -> LetterBox {
        let shut = Set(file.letters.filter { $0.state != "opened" }.map(\.id))
        return LetterBox(letters: file.letters, foot: file.foot.filter { !shut.contains($0.id) })
    }
    public func letter(_ id: String) throws -> Letter {
        guard let l = file.full[id] else { throw CocoaError(.fileNoSuchFile) }
        return l
    }
    public func open(_ id: String) throws -> Letter {
        let f = try letter(id)
        guard let i = file.letters.firstIndex(where: { $0.id == id }) else { throw CocoaError(.fileNoSuchFile) }
        file.letters[i].state = "opened"
        file.letters[i].place = f.place
        file.letters[i].era = f.era
        file.letters[i].year = f.year
        file.letters[i].time = f.time
        file.letters[i].art = f.art
        return f
    }
    public func asset(_ path: String) throws -> Data {
        guard !path.contains("..") else { throw CocoaError(.fileReadInvalidFileName) }
        return try Data(contentsOf: dir.appendingPathComponent(path))
    }
    public func weather() -> Weather? { sky }
}
