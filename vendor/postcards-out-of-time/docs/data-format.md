# 数据格式 · Data format

时间一律是毫秒（Unix 时间 × 1000）。没有的字段直接不写。
Timestamps are Unix time in milliseconds. Leave out anything you do not have.

完整的例子 / A complete example: [`Examples/Demo/Mailbox/mailbox.json`](../Examples/Demo/Mailbox/mailbox.json)

## `GET /box`

```json
{
  "letters": [
    { "id": "rhone", "state": "opened", "sent": 1795996800000, "arrive": 1796023584000,
      "env": { "paper": "victorian", "seal": "wax", "sealName": "jin", "to": "For You", "from": "From the Traveller" },
      "stamp": "art/rhone_stamp.jpg", "art": "art/rhone_s.jpg",
      "place": "Arles, by the Rhône", "year": 1888, "era": "September, night", "time": "Clear, every star out" },
    { "id": "magpie", "state": "arrived", "sent": 1796558400000, "arrive": 1796585184000,
      "env": { "paper": "herbarium", "seal": "wax", "sealName": "zi" }, "stamp": "art/magpie_stamp.jpg" },
    { "id": "next", "state": "transit", "sent": 1796851296000, "arrive": 1796872896000 }
  ],
  "foot": [ { "id": "rhone", "place": "Arles, by the Rhône", "year": 1888, "era": "September, night", "geo": [43.68, 4.63] } ]
}
```

| `state` | |
|---|---|
| `writing` | 还在写 / being written |
| `transit` | 在路上，到的时间是 `arrive` / on the way until `arrive` |
| `arrived` | 到了，没拆。**别给地点、年份和图** / here, unopened. **No place, year or picture** |
| `opened` | 拆过，在架子上 / opened, on the rack |

- `art`：明信片小图，3:2，宽 600 左右 / small picture, 3:2, about 600 wide.
- `stamp`：邮票，2:3，宽 320 左右，齿孔会自己画 / stamp, 2:3, about 320 wide. The perforation is drawn for you.
- `year`：负数是公元前，可以没有 / negative for BCE, optional.
- `foot`：地图上的站，只放拆过的。`geo` 是 `[纬度, 经度]`，没有就算「不在地图上」 / stops on the map, opened letters only. `geo` is `[latitude, longitude]`; without it the place is "on no map".
- `foot[].us`：一起去过的那几回，一串文字，可以没有 / notes about visits you made there together, optional.

## `GET /letters/{id}` · `POST /letters/{id}/open`

上面那些，再加 / Everything above, plus:

| | |
|---|---|
| `art` | 大图，宽 1200 以上 / large picture, 1200 wide or more |
| `back` | 明信片背面那几句 / the lines on the back |
| `body` | 正文，段落之间空一行，单独一行 `· · ·` 是分隔 / the letter; blank line between paragraphs, `· · ·` on its own is a break |
| `heart` | 出发前封在信里的心里话，可以没有 / sealed in before setting off, optional |
| `letter` | 信纸的颜色：`xuan` `washi` `vellum` `papyrus` `writing` `cold` `peach` `sky` `bamboo` `lotus` `apricot` / tint of the paper |
| `song`, `songTitle` | 声音文件的路径和歌名 / path of a sound file, and its title |
| `enclosures` | `[{ "name", "note", "image" 或 "svg" }]` 随信的小东西 / small things that came with it |

## 信封 · `env`

![Papers](images/papers.jpg)

从左到右、从上到下 / left to right, top to bottom:
`byzantine` `celtic` `chart` `deco` `dunhuang` `east` `frost` `greek` ·
`herbarium` `illum` `ink` `kraft` `lacquer` `modern` `myth` `north` ·
`nouveau` `papyrus` `persia` `sakura` `song` `starmap` `venice` `victorian` · `wa` `west`

| | |
|---|---|
| `paper` | 上面的一种 / one of the above |
| `custom` | 自己的纸，图的路径，给了就不用 `paper` / path of your own paper, replaces `paper` |
| `dark` | 深色的纸写 `true`，字会变浅（`celtic` `deco` `lacquer` `myth` `persia` `starmap`）/ `true` for dark papers, so the writing turns light |
| `seal` | `wax` 火漆，`chop` 封签 / wax, or a paper strip with a red chop |
| `sealName` | 火漆颜色 / wax colour: `shenhong` 深红 `zhuhong` 朱红 `jin` 金 `dianqing` 靛青 `taolv` 绿 `zi` 紫 `mohei` 墨黑 |
| `sealGlyph` | 压在上面的一个字 / one glyph pressed into it |
| `sealColor` | 蜡屑的两个颜色 / two colours for the crumbs, `["#5e1414", "#9c2b22"]` |
| `ring`, `mid` | 邮戳外圈和当中的字 / text around and inside the postmark |
| `to`, `from` | 收信人和寄信人，照原样写上去 / written as given |
| `vertical` | 竖着写收信人，中文用 / write the addressee vertically |

## 服务器的其它网址 · Everything else the server answers

| | |
|---|---|
| `POST /depart` `{"ask": "长安，上元夜"}` | 叫它去；`ask` 空着就它自己挑。回 `{"id"}` / sends it somewhere, or anywhere when `ask` is empty |
| `POST /letters` | 你的 AI 自己写好的稿子，直接寄。不合格回 422 和要改的地方 / posts a draft your own AI wrote; 422 lists what to change |
| `POST /letters/schema` | 稿子的 JSON Schema / the JSON Schema of a draft |
| `POST /letters/{id}/deliver` | 这封马上到 / arrives at once |
| `POST /letters/{id}/redraw` `{"which": "art", "prompt": "…"}` | 重画 `art`、`stamp` 或 `paper` / paints one picture again |
| `GET /chat/note` · `POST /chat/reply` `{"text", "user"}` | 接聊天用，见 README / for your chat, see the README |

状态只会往前走 / A letter only moves forward: `writing` → `transit` → `arrived` → `opened`。写到一半重启，开机接着写；图没画成，信照样寄，过后补画三次 / After a restart an unfinished letter is written again; a letter is posted even when a picture fails, and the picture is tried three more times.
