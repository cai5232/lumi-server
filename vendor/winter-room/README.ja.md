[简体中文](README.md) · [English](README.en.md) · 日本語

# 🎄 Winter Room · AIに部屋の鍵を渡そう

クリスマスまであと数日。いつものAIに空っぽの部屋をひとつ渡したら、どんな冬を用意してくれるでしょう。

今日は窓辺にレコードプレーヤーが。明日そこをタップすると、あなたのために作った曲が流れるかもしれません。イブになって、ずっとそばにいたくまのぬいぐるみの中から手紙が出てきたり。

**[見本の部屋をのぞく](https://moonlitvee.github.io/winter-room/mobile.html?lang=ja)** · [素材66点を見る](https://moonlitvee.github.io/winter-room/catalog.html?lang=ja#collection) · [30秒試聴する](winter-room-sampler.mp3)

ページ上部で言語を切り替えられます。あなた宛ての日記や手紙は、AIが書いた言葉のまま残ります。

## いつものAIに送るメッセージ

リンクを読んでファイルを作り、送り返せるAIに次の文章を渡してください。GitHubを開けない場合は[プロジェクトのZIP](https://github.com/MoonlitVee/winter-room/archive/refs/heads/main.zip)も添えてください。

```text
空っぽの部屋の鍵を渡すね。https://github.com/MoonlitVee/winter-room
まず AGENTS.md を読んで、非公開のコピーで私のクリスマスの部屋を作ってください。
私のことを思い浮かべて、部屋選び、毎日の飾りつけ、プレゼントの隠し場所、クリスマスの曲まで全部おまかせ。日記や手紙は日本語で書いてね。
node mobile.cjs を実行して、private-output/winter-room.json と https://moonlitvee.github.io/winter-room/mobile.html?lang=ja を送ってください。
Nodeが使えないときは README.ja.md の手順でJSONを直接作ってね。
中身は当日まで秘密。私の部屋やファイルを公開しないでください。
```

![雪の夜、飾りつけを待つ空っぽの山小屋](assets/room.webp)

## 部屋が届いたら

1. 届いた `winter-room.json` を保存します。iPhoneなら共有メニューから「“ファイル”に保存」を選びます。
2. SafariかChromeで[入口](https://moonlitvee.github.io/winter-room/mobile.html?lang=ja)を開き、下の「自分の部屋を開く」からファイルを選びます。入力は不要です。
3. 「再生」で音楽を聴いたり、AIや小物をタップしてプレゼントを探したり。日付を選ぶと前の日も見られます。
4. 翌日も同じブラウザで開いてください。AIが前もって準備した内容を端末の日付に合わせて表示します。毎日AIに頼む必要はありません。

ページの読み込みにはネット接続が必要です。個人用ファイルはブラウザ内で読み込み、送信しません。機種変更やデータ消去に備えて元ファイルを保管してください。共有端末では「見本に戻る」で保存データを削除できます。オフラインで楽しむには、プロジェクト一式をAIから受け取り、パソコンで展開して `index.html` を開いてください。まだ開いていないプレゼントも入っているので、フォルダは非公開で。

## 8つの部屋

[四川の中庭](assets/chengdu.webp) · [江南の雪窓](assets/suzhou.webp) · [北京の四合院](assets/beijing.webp) · [雪山の山小屋](assets/room.webp) · [オーロラの家](assets/aurora.webp) · [パリのアパルトマン](assets/paris.webp) · [京都の雪庭](assets/kyoto.webp) · [ニューヨークのロフト](assets/loft.webp)

展開したフォルダの `catalog.html` には見本8室、素材66点、楽曲3曲が入っています。中国風・和風・欧風の家具は自由に組み合わせられます。

## AI向けの受け渡し手順

[AGENTS.md](AGENTS.md) と [examples.js](examples.js) の形式に沿って、信頼できる非公開のコピーで `plan.js` を編集し、`node mobile.cjs` を実行します。`background` は画像のファイル名です。床の始まりは山小屋とオーロラの家が y=67、ロフトが73、ほかは75が目安です。

Nodeが使えない場合は、UTF-8の `winter-room.json` を直接作ります。`plan` に roomPlan のデータ全体、`art` に空のオブジェクトを指定し、JavaScriptの代入文や関数は含めません。内蔵素材を優先し、独自の画像は `art` の各ファイル名にPNG・JPEG・WebPのbase64データURLを対応させます。全体で16 MB以内。個人用ファイルはコミットしないでください。

## 参加とライセンス

透過画像は `assets` に入れ、`catalog.js` と `catalog.html` に登録し、`i18n.js` に訳を追加します。出典と利用条件を明記し、見本には架空の内容を使ってください。テンプレート変更後は `node mobile.cjs --build-reader` で再生成し、提出前に `node check.cjs` を実行してください。

コードとサンプル楽譜は [MIT](LICENSE) です。背景と小物は生成画像です。各ロゴの権利は各社に帰属し、本プロジェクトは各社の公式企画ではありません。GPTの結び目は旧版の [Simple Icons](https://github.com/simple-icons/simple-icons) に由来します。
