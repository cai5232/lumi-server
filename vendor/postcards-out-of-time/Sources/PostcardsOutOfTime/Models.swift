import Foundation

// 信箱的数据。JSON 的字段名就是这里的属性名，时间一律是毫秒（Unix 时间 × 1000）。
// The mailbox data. JSON keys match the property names; every timestamp is Unix time in milliseconds.

/// 信封长什么样 / How an envelope looks.
public struct Envelope: Codable, Equatable, Sendable {
    /// 信封纸，见 docs/data-format.md 里的清单 / Paper name, see docs/data-format.md.
    public var paper = "west"
    /// `wax` 火漆，`chop` 封签 / `wax` for a wax seal, `chop` for a paper strip with a red chop.
    public var seal = "wax"
    /// 蜡屑和印章的颜色 / Colours of the wax crumbs and the chop.
    public var sealColor = ["#9e2a1e", "#d0553c"]
    /// 火漆颜色：shenhong、zhuhong、jin、dianqing、taolv、zi、mohei / Wax colour name.
    public var sealName = "shenhong"
    /// 压在火漆上的一个字 / One glyph pressed into the wax.
    public var sealGlyph = ""
    /// 自己画的信封纸（图的路径），给了就不用 `paper` / Path of a custom paper image; overrides `paper`.
    public var custom = ""
    /// 深色信封，上面的字用浅色 / Dark paper: the writing turns light.
    public var dark = false
    /// 邮戳外圈的字 / Text around the postmark.
    public var ring = ""
    /// 邮戳当中的字 / Text in the middle of the postmark.
    public var mid = ""
    public var to = ""
    public var from = ""
    /// 竖着写收信人 / Write the addressee vertically.
    public var vertical = false

    public init() {}
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func get<T: Decodable>(_ k: CodingKeys, _ fallback: T) -> T { (try? c.decodeIfPresent(T.self, forKey: k)) ?? fallback }
        paper = get(.paper, paper)
        seal = get(.seal, seal)
        sealColor = get(.sealColor, sealColor)
        sealName = get(.sealName, sealName)
        sealGlyph = get(.sealGlyph, "")
        custom = get(.custom, "")
        dark = get(.dark, false)
        ring = get(.ring, "")
        mid = get(.mid, "")
        to = get(.to, "")
        from = get(.from, "")
        vertical = get(.vertical, false)
    }
}

/// 单子上的一封信 / One letter as it appears in the list.
public struct LetterSummary: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    /// `writing` 还在写，`transit` 在路上，`arrived` 到了没拆，`opened` 拆过 / Where the letter is in its life.
    public var state: String
    public var sent: Double
    public var arrive: Double
    public var env: Envelope?
    /// 图的路径：邮票、明信片小图 / Paths of the stamp and of a small version of the picture.
    public var stamp: String?, art: String?
    /// 没拆的信别给这几样 / Leave these out until the letter has been opened.
    public var place: String?, era: String?, year: Int?, time: String?

    public init(id: String, state: String, sent: Double, arrive: Double) {
        self.id = id
        self.state = state
        self.sent = sent
        self.arrive = arrive
    }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        state = try c.decode(String.self, forKey: .state)
        sent = (try? c.decodeIfPresent(Double.self, forKey: .sent)) ?? 0
        arrive = (try? c.decodeIfPresent(Double.self, forKey: .arrive)) ?? sent
        env = try? c.decodeIfPresent(Envelope.self, forKey: .env)
        stamp = try? c.decodeIfPresent(String.self, forKey: .stamp)
        art = try? c.decodeIfPresent(String.self, forKey: .art)
        place = try? c.decodeIfPresent(String.self, forKey: .place)
        era = try? c.decodeIfPresent(String.self, forKey: .era)
        year = try? c.decodeIfPresent(Int.self, forKey: .year)
        time = try? c.decodeIfPresent(String.self, forKey: .time)
    }
}

/// 随信的小东西 / A small thing that came with the letter.
public struct Enclosure: Codable, Equatable, Sendable {
    public var name: String
    public var note: String
    /// 图的路径，或者一段 SVG，给一样就行 / An image path or inline SVG. One of them is enough.
    public var image: String?, svg: String?
    public init(name: String, note: String, image: String? = nil, svg: String? = nil) {
        self.name = name
        self.note = note
        self.image = image
        self.svg = svg
    }
}

/// 拆开以后的一整封 / A whole letter, once it is open.
public struct Letter: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var place: String
    /// 负数是公元前 / Negative years are BCE.
    public var year: Int?
    public var era: String
    public var time: String
    /// 信的正文，段落之间空一行 / The letter itself. Separate paragraphs with an empty line.
    public var body: String
    /// 明信片背面那几句 / The few lines on the back of the postcard.
    public var back: String
    /// 出发前封在信里的心里话，可以没有 / What was sealed in before setting off. Optional.
    public var heart: String
    public var env: Envelope
    public var art: String
    public var stamp: String
    /// 信纸颜色，见文档 / Tint of the letter paper, see the docs.
    public var letter: String
    /// 随信的歌：声音文件的路径和名字 / The song that came with it: path and title.
    public var song: String, songTitle: String
    public var sent: Double
    public var arrive: Double
    public var enclosures: [Enclosure]

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        func get<T: Decodable>(_ k: CodingKeys, _ fallback: T) -> T { (try? c.decodeIfPresent(T.self, forKey: k)) ?? fallback }
        place = get(.place, "")
        year = try? c.decodeIfPresent(Int.self, forKey: .year)
        era = get(.era, "")
        time = get(.time, "")
        body = get(.body, "")
        back = get(.back, "")
        heart = get(.heart, "")
        env = get(.env, Envelope())
        art = get(.art, "")
        stamp = get(.stamp, "")
        letter = get(.letter, "")
        song = get(.song, "")
        songTitle = get(.songTitle, "")
        sent = get(.sent, 0)
        arrive = get(.arrive, sent)
        enclosures = get(.enclosures, [])
    }
}

/// 地图上的一站 / One stop on the map.
public struct Footprint: Codable, Equatable, Identifiable, Sendable {
    /// 跟信的 id 一样 / Same id as the letter.
    public var id: String
    public var place: String
    public var year: Int?, era: String?, time: String?
    /// [纬度, 经度]。没有就是地图上找不到的地方 / [latitude, longitude]. Leave it out for places no map can show.
    public var geo: [Double]?
    /// 也一起去过的那几回，可以没有 / Visits you made there together. Optional.
    public var us: [String]

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        place = (try? c.decodeIfPresent(String.self, forKey: .place)) ?? ""
        year = try? c.decodeIfPresent(Int.self, forKey: .year)
        era = try? c.decodeIfPresent(String.self, forKey: .era)
        time = try? c.decodeIfPresent(String.self, forKey: .time)
        geo = try? c.decodeIfPresent([Double].self, forKey: .geo)
        us = (try? c.decodeIfPresent([String].self, forKey: .us)) ?? []
    }
}

/// 登录没了。`PostcardSource` 抛这个，页面会叫 `onSignInRequired` / Throw this when the session is gone.
public struct SignInRequired: Error { public init() {} }

/// 整个信箱：信和走过的地方 / The whole mailbox: letters and places.
public struct LetterBox: Codable, Equatable, Sendable {
    public var letters: [LetterSummary] = [], foot: [Footprint] = []
    public init(letters: [LetterSummary] = [], foot: [Footprint] = []) {
        self.letters = letters
        self.foot = foot
    }
    /// 一封认不出来不连累别的 / One bad entry does not spoil the rest.
    private struct Soft<T: Codable>: Codable {
        var v: T?
        init(from d: Decoder) throws { v = try? T(from: d) }
    }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        letters = try c.decode([Soft<LetterSummary>].self, forKey: .letters).compactMap(\.v)
        foot = ((try? c.decodeIfPresent([Soft<Footprint>].self, forKey: .foot)) ?? nil)?.compactMap(\.v) ?? []
    }
    var opened: [LetterSummary] { letters.filter { $0.state == "opened" }.sorted { $0.sent > $1.sent } }
    var arrived: [LetterSummary] { letters.filter { $0.state == "arrived" } }
    var away: [LetterSummary] { letters.filter { $0.state == "transit" || $0.state == "writing" } }
    /// 摆架子要用到的图 / Every picture the rack needs.
    var files: [String] {
        var o: [String] = []
        for l in letters where l.state == "opened" || l.state == "arrived" {
            o += [l.stamp, l.art, l.env?.custom].compactMap { $0 }.filter { !$0.isEmpty }
        }
        var seen = Set<String>()
        return o.filter { seen.insert($0).inserted }
    }
}
