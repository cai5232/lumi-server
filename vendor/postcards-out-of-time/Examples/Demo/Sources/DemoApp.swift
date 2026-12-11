import PostcardsOutOfTime
import SwiftUI

@main
struct DemoApp: App {
    var body: some Scene { WindowGroup { DemoView() } }
}

struct DemoView: View {
    private let chinese = Locale.preferredLanguages.first?.hasPrefix("zh") ?? false
    private var options: PostcardRackOptions {
        var o = PostcardRackOptions()
        o.text = chinese ? .chinese : .english
        o.cache = ProcessInfo.processInfo.environment["MAILBOX_URL"] != nil ? "server" : chinese ? "demo-zh" : "demo-en"
        o.playsSongs = true
        return o
    }
    /// 接 server/server.py：在 Xcode 的 Scheme 里加环境变量 MAILBOX_URL=http://localhost:8787，有 TOKEN 再加 MAILBOX_TOKEN
    /// To use server/server.py, set MAILBOX_URL (and MAILBOX_TOKEN) in the scheme's environment variables.
    private var source: any PostcardSource {
        let env = ProcessInfo.processInfo.environment
        if let url = env["MAILBOX_URL"].flatMap(URL.init(string:)) {
            return HTTPPostcardSource(base: url, headers: env["MAILBOX_TOKEN"].map { ["Authorization": "Bearer \($0)"] } ?? [:])
        }
        let folder = Bundle.main.resourceURL!.appendingPathComponent("Mailbox")
        return try! FolderPostcardSource(folder: folder, name: chinese ? "mailbox.zh.json" : "mailbox.json")
    }
    var body: some View {
        PostcardRack(source: source, options: options).ignoresSafeArea()
    }
}
