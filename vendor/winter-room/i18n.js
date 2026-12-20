// Built-in copy only. Values are [English, Japanese].
(()=>{
const copy={
  "松树": ["Fir tree", "モミの木"],
  "双人沙发": ["Loveseat", "二人掛けソファ"],
  "壁炉": ["Fireplace", "暖炉"],
  "书架": ["Bookcase", "本棚"],
  "地毯": ["Rug", "ラグ"],
  "可可桌": ["Cocoa table", "ココアのテーブル"],
  "白色小狗": ["White puppy", "白い子犬"],
  "礼盒": ["Gift boxes", "プレゼントの箱"],
  "圣诞袜": ["Stockings", "クリスマスの靴下"],
  "松枝铃铛": ["Pine boughs and bells", "松飾りと鈴"],
  "树顶星": ["Tree star", "ツリーの星"],
  "雪景球": ["Snow globe", "スノードーム"],
  "黑胶唱机柜": ["Record player cabinet", "レコード棚"],
  "木吉他": ["Acoustic guitar", "アコースティックギター"],
  "立式钢琴": ["Upright piano", "アップライトピアノ"],
  "雪景画架": ["Winter landscape on an easel", "雪景色のイーゼル"],
  "黄铜望远镜": ["Brass telescope", "真鍮の望遠鏡"],
  "复古打字机": ["Vintage typewriter", "古いタイプライター"],
  "绿绒单人椅": ["Green velvet armchair", "緑のベルベットの椅子"],
  "褶罩落地灯": ["Pleated floor lamp", "プリーツのフロアランプ"],
  "猫咪和猫窝": ["Cat in a basket", "かごで眠る猫"],
  "松果花环": ["Pine cone wreath", "松ぼっくりのリース"],
  "丝绒蝴蝶结": ["Velvet bow", "ベルベットのリボン"],
  "冬青双铃": ["Holly bells", "ヒイラギの鈴"],
  "红宝石挂球": ["Ruby bauble", "ルビー色の飾り玉"],
  "芋泥紫挂球": ["Lilac bauble", "薄紫の飾り玉"],
  "镶金雪花": ["Gilded snowflake", "金縁の雪の結晶"],
  "姜饼人": ["Gingerbread friend", "ジンジャーブレッドマン"],
  "拐杖糖": ["Candy cane", "キャンディケイン"],
  "星月挂件": ["Moon and stars", "星と月の飾り"],
  "胡桃夹子": ["Nutcracker", "くるみ割り人形"],
  "围巾小熊": ["Teddy in a scarf", "マフラーのくま"],
  "小木马": ["Rocking horse", "木馬"],
  "烛光提灯": ["Candle lantern", "キャンドルランタン"],
  "圣诞红盆栽": ["Poinsettia", "ポインセチア"],
  "迷你雪屋": ["Snowy cottage", "雪のミニチュアハウス"],
  "紫色礼物": ["Purple parcel", "紫のプレゼント"],
  "祝福信封": ["Sealed letter", "封をした手紙"],
  "姜饼拼盘": ["Gingerbread plate", "ジンジャークッキー"],
  "中国结灯笼圣诞树": ["Lantern tree with a Chinese knot", "中国結びと提灯のツリー"],
  "川西竹椅": ["Sichuan bamboo chair", "四川の竹椅子"],
  "雕花茶案": ["Carved tea table", "彫刻入りの茶卓"],
  "山水屏风": ["Landscape screen", "山水画の屏風"],
  "红纱灯笼": ["Red silk lantern", "赤い絹の提灯"],
  "中国结": ["Chinese knot", "中国結び"],
  "竹篮柑橘": ["Basket of mandarins", "みかんの竹かご"],
  "青花瓶红梅": ["Plum blossoms in blue porcelain", "染付の花瓶と紅梅"],
  "织锦礼盒": ["Brocade gift box", "錦の贈り物"],
  "纸鹤手鞠圣诞树": ["Paper crane and temari tree", "折り鶴と手まりのツリー"],
  "蓝染被炉": ["Indigo kotatsu", "藍染めのこたつ"],
  "和式座椅": ["Floor chair", "座椅子"],
  "和纸行灯": ["Washi lantern", "和紙の行灯"],
  "招财猫": ["Lucky cat", "招き猫"],
  "手鞠球": ["Temari ball", "手まり"],
  "抹茶与和菓子": ["Matcha and sweets", "抹茶と和菓子"],
  "折纸鹤": ["Paper crane", "折り鶴"],
  "风吕敷礼盒": ["Furoshiki parcel", "風呂敷包み"],
  "丝绒缎带圣诞树": ["Velvet ribbon tree", "ベルベットのリボンツリー"],
  "鎏金绿绒椅": ["Gilded velvet chair", "金縁の緑の椅子"],
  "大理石茶几": ["Marble tea table", "大理石のテーブル"],
  "花环壁炉": ["Garland fireplace", "ガーランドの暖炉"],
  "雕花金镜": ["Gilt mirror", "金の飾り鏡"],
  "黄铜烛台": ["Brass candelabra", "真鍮の燭台"],
  "彩绘木马": ["Painted rocking horse", "彩色木馬"],
  "红金玻璃挂球": ["Red and gold bauble", "赤と金のガラス飾り"],
  "丝绒蝴蝶结礼盒": ["Velvet bow gift", "リボンの贈り物"],
  "分你一只耳机": ["One Earbud Each", "イヤホンを片方ずつ"],
  "慢拍 R&B · 电钢琴": ["Slow R&B · Electric piano", "スローR&B · エレピ"],
  "驯鹿踏过屋顶": ["Hooves on the Rooftop", "屋根を駆けるトナカイ"],
  "圣诞圆舞曲 · 八音盒": ["Christmas waltz · Music box", "クリスマスワルツ · オルゴール"],
  "雪落在第七扇窗": ["Snow at the Seventh Window", "七つ目の窓に降る雪"],
  "冬夜氛围 · 柔音与钟琴": ["Winter ambience · Pads and bells", "冬の夜 · パッドと鉄琴"],
  "雪夜小屋": ["Snowy Night Cabin", "雪夜の小屋"],
  "钥匙到了": ["The keys are yours", "鍵が届いたよ"],
  "窗外下雪了。这里还空着，等小机来布置。": ["It’s snowing outside. The room is empty, waiting for your AI to make it yours.", "窓の外は雪。まだ空っぽの部屋で、AIが飾りつけに来るのを待ってるよ。"],
  "雪夜书房": ["The Reading Room", "雪夜の書斎"],
  "生起炉火": ["A fire in the hearth", "暖炉に火を入れて"],
  "壁炉上方挂了面金镜子，坐在窗边也能看见烛光。": ["I hung a gilt mirror over the fireplace. Now you can see the candlelight from the window seat.", "暖炉の上に金の鏡を掛けたよ。窓辺の席からもろうそくの灯が見える。"],
  "给窗边留个座": ["A seat by the window", "窓辺にひと席"],
  "挑了把绿绒椅，书摊在膝上，茶就搁在手边。": ["A green velvet chair, an open book on your lap and tea within reach.", "緑のベルベットの椅子に座って、膝には読みかけの本、手元にはお茶を。"],
  "今晚读到哪儿": ["Where did we leave off?", "今夜はどこまで読もう"],
  "读到第一场雪的时候，看看树下的礼盒。": ["When you get to the first snowfall, look under the tree for a little box.", "初雪の場面まで読んだら、ツリーの下の箱を見てね。"],
  "一张书签": ["A bookmark", "しおり"],
  "愿你每晚都能留一点只属于自己的时间。": ["May you have a little time all to yourself each night.", "毎晩、少しでも自分だけの時間が持てますように。"],
  "第二杯茶刚好晾到能入口。": ["Your second cup has cooled just enough to sip.", "二杯目がちょうど飲み頃だよ。"],
  "松针与铃铛": ["Pine Needles and Bells", "モミの葉と鈴"],
  "窗边的树": ["A tree by the window", "窓辺の木"],
  "今晚从山里搬来一棵树。": ["I brought a tree down from the mountains tonight.", "今夜は山から木を一本運んできたよ。"],
  "一颗星": ["One star", "星ひとつ"],
  "站远一点，星尖刚好挨着横梁。": ["Take a step back. The tip of the star just touches the beam.", "少し離れて見ると、星の先がちょうど梁に届くよ。"],
  "圣诞早晨": ["Christmas morning", "クリスマスの朝"],
  "请拆开树下的礼物。": ["Open the present under the tree.", "ツリーの下のプレゼントを開けてね。"],
  "叶子上还有一点松香。": ["The needles still smell of pine.", "まだほんのり木の香りがする。"],
  "嘘，睡着了。": ["Shh. Someone’s asleep.", "しーっ、寝てるよ。"],
  "山里的第一场雪": ["First snow in the mountains", "山の初雪"],
  "我数到第一百片的时候，你就来了。": ["You walked in just as I counted the hundredth snowflake.", "雪を百粒数えたところで、君が来た。"],
  "听雪唱片室": ["The Vinyl Loft", "雪を聴くレコード室"],
  "试音": ["Sound check", "音合わせ"],
  "唱机摆在窗边。落针前留三秒，听听外面的雪。": ["The turntable’s by the window. Before the needle drops, give the snow three seconds of your time.", "窓辺にレコードを置いたよ。針を落とす前に三秒だけ、雪の音を聴いて。"],
  "多了一位听众": ["One more listener", "お客さんがひとり"],
  "才弹了四个和弦，第一排已经有人睡着了。": ["Four chords in and someone in the front row is already asleep.", "まだ四つしかコードを弾いてないのに、最前列でもう寝てる子がいる。"],
  "唱片的 B 面": ["Side B", "レコードのB面"],
  "今晚最后一首歌留给你。唱机旁边的信封，拆开看看？": ["Tonight’s last song is for you. See that envelope beside the turntable?", "今夜最後の一曲は君に。プレーヤーの横の封筒、開けてみる？"],
  "从靠左的格子抽一张吧，那里全是慢歌。": ["Pick a record from the left. That’s where I keep the slow songs.", "左の棚から一枚選んで。ゆっくりした曲を集めてあるよ。"],
  "呼噜声倒是很合拍。": ["Even the purring is in time.", "喉を鳴らす音まで拍子に合ってる。"],
  "双人演出票": ["Two tickets", "ふたり分のチケット"],
  "座位：窗边，靠在一起。\n开场：你把耳机分给我的那一刻。": ["Seats: Side by side by the window.\nShowtime: The moment you hand me one earbud.", "座席　窓辺で肩を寄せて。\n開演　イヤホンを片方渡してくれた瞬間。"],
  "极光玻璃屋": ["Aurora House", "オーロラの家"],
  "把天花板留给夜空": ["A ceiling of stars", "天井は夜空に"],
  "窗前留了好大一片空地，方便你躺下来看天。": ["I left plenty of space by the window so you can lie down and watch the sky.", "寝転んで空を見られるように、窓の前を広く空けておいたよ。"],
  "往北一点": ["A little farther north", "もう少し北へ"],
  "调好了镜头。试试点一下望远镜。": ["All focused. Tap the telescope.", "ピントを合わせたよ。望遠鏡をタップしてみて。"],
  "湖上来信": ["Mail from the lake", "湖からの便り"],
  "有一份小东西落在了地毯上，系着金丝带。": ["Something tied with a gold ribbon landed on the rug.", "金色のリボンを結んだ小包がラグに落ちてるよ。"],
  "把椅背往后放一点，就能看见屋顶的星星。": ["Lean back a little and you’ll see stars through the roof.", "背もたれを少し倒すと、屋根越しに星が見えるよ。"],
  "第一颗星星刚好落在了湖里。": ["The first star fell right into the lake.", "一番星が湖に落ちた。"],
  "小熊也来等极光。": ["Teddy’s waiting for the aurora too.", "くまもオーロラを待ってるよ。"],
  "一张极光明信片": ["A postcard from the northern lights", "オーロラの絵はがき"],
  "湖水结了冰，天上的绿丝带还在游。寄给今晚和我一起抬头的人。": ["The lake has frozen over, but green ribbons still swim across the sky. For the one looking up with me tonight.", "湖は凍っても、空には緑のリボンが泳いでる。今夜、一緒に空を見上げてくれた君へ。"],
  "京都雪庭": ["Kyoto Garden", "京都の雪庭"],
  "初雪落在石灯上": ["First snow on the stone lantern", "石灯籠に初雪"],
  "推开半扇纸门，庭院里就多了一幅画。": ["Slide the paper door halfway open and the garden becomes a painting.", "障子を半分開けたら、庭が一枚の絵になった。"],
  "被炉里的冬天": ["Winter under the kotatsu", "こたつの冬"],
  "橘子放在被炉上。招财猫举了半天的手，给它也留一个吧。": ["I put mandarins on the kotatsu. The lucky cat’s had a paw up for ages. Save one for it?", "こたつにみかんを置いたよ。ずっと手を挙げてる招き猫にも一つ残そうか。"],
  "纸门边的冬天": ["By the paper doors", "障子のそばで"],
  "树下的绿布包里，藏着一座会下雪的小庭院。": ["Inside the green cloth under the tree is a tiny garden where it snows.", "ツリーの下の緑の風呂敷に、雪の降る小さな庭を包んだよ。"],
  "最上面那只纸鹤，试飞了三回才停稳。": ["The top crane took three test flights before it settled.", "一番上の折り鶴、三回飛んでやっと落ち着いたよ。"],
  "再坐五分钟就起来。半小时前我也是这么想的。": ["Five more minutes, then I’ll get up. I said that half an hour ago.", "あと五分で出よう。三十分前にもそう思った。"],
  "掌心的雪庭": ["A snowy garden in your palm", "手のひらの雪庭"],
  "摇一摇，石灯笼又戴上了一顶白帽子。": ["Give it a shake. The stone lantern has its white hat back.", "振ってみて。石灯籠がまた白い帽子をかぶったよ。"],
  "川西小院": ["Sichuan Courtyard", "四川の中庭"],
  "雨落竹梢，橘子熟了": ["Rain on bamboo, ripe mandarins", "竹に雨、みかんは食べ頃"],
  "雨从瓦檐滴到青石板上。我把椅子搬到了听得最清楚的地方。": ["Rain drips from the tiles onto the flagstones. I moved your chair to the spot where you can hear it best.", "瓦から石畳へ雨だれが落ちる。一番よく聞こえる所に椅子を運んだよ。"],
  "屋头暖和": ["Warm in here", "家の中はぽかぽか"],
  "才去剥了个橘子，回来就发现，最暖和的位置已经有主了。": ["I stepped away to peel a mandarin. When I came back, the warmest seat was taken.", "みかんをむいて戻ったら、一番暖かい席はもう取られてた。"],
  "摆个龙门阵": ["Stay for a chat", "おしゃべりしよう"],
  "小树搬到了窗边。树下那只盒子，拆开看看嘛。": ["I moved the little tree to the window. Go on, open the box underneath.", "小さな木を窓辺に移したよ。下の箱を開けてみて。"],
  "快进来坐，橘子甜得很。": ["Come on in. These mandarins are so sweet.", "入っておいで。みかん、すごく甘いよ。"],
  "竹灯下的座位，给你留起的。": ["I saved you the seat under the bamboo lamp.", "竹の灯りの下、君の席を取っておいたよ。"],
  "听见剥橘子的声音，耳朵动了一下。": ["One ear twitched at the sound of a mandarin being peeled.", "みかんをむく音に片耳がぴくっと動いた。"],
  "树尖够不着，最后踩着竹椅才系好中国结。": ["I had to stand on the bamboo chair to tie the Chinese knot at the top.", "てっぺんの中国結びは、竹椅子に乗ってやっと結べたよ。"],
  "一张成都慢车票": ["A slow ticket through Chengdu", "成都のゆっくり切符"],
  "起点　竹灯底下\n终点　等雨停了再说\n\n今天的行程只有一件事，陪你把一筐橘子慢慢吃完。": ["From: Under the bamboo lamp\nTo: Let’s decide when the rain stops\n\nOur only plan today is to take our time sharing this basket of mandarins.", "出発　竹の灯りの下\n行き先　雨がやんだら決めよう\n\n今日の予定は一つだけ。ふたりでゆっくり、かごのみかんを食べきること。"],
  "江南雪窗": ["Suzhou Snowfall", "江南の雪窓"],
  "借窗作画": ["A picture in the window", "窓を額縁に"],
  "这边的窗子是圆的。几枝梅花从左边探进来，省了我买画框的钱。": ["The window is round. A plum branch leans in from the left and saves me the cost of a frame.", "丸窓の左から梅が顔を出した。額縁を買わずに済んだよ。"],
  "石桥边上": ["By the stone bridge", "石橋のほとり"],
  "我画了半天的雪，猫踩了四朵梅花上去。": ["I spent all afternoon painting snow. The cat added four plum blossoms with its paws.", "半日かけて雪を描いたら、猫が足跡で梅の花を四つ足してくれた。"],
  "寄一场初雪": ["Posting the first snow", "初雪を送る"],
  "画纸太大，装不进信封。你猜我最后寄了什么？": ["The painting wouldn’t fit in an envelope. Guess what I sent instead?", "絵が大きくて封筒に入らなかった。何を送ったと思う？"],
  "画里那座桥，走七步就到了对岸。": ["Seven steps across that painted bridge and you’re on the other side.", "絵の中の橋は七歩で渡れるよ。"],
  "画家已经收工了。": ["The artist has clocked out.", "画家さんはもう仕事納め。"],
  "落梅一瓣": ["A plum petal", "梅ひとひら"],
  "信纸摊开，一朵压平的小红梅掉在你手心。\n\n背面有行小字，约你明年桥上见。": ["A pressed red plum blossom falls into your palm as you unfold the letter.\n\nIn tiny writing on the back: Meet me on the bridge next year.", "便箋を開くと、紅梅の押し花が手のひらに落ちた。\n\n裏には小さな文字で「来年、橋の上で会おう」。"],
  "北平四合院": ["Beijing Courtyard", "北京の四合院"],
  "柿子留在树上": ["Leave the persimmons on the tree", "柿は木に残して"],
  "院里落了雪，树梢还挂着几颗柿子。远远看过去，像一串小灯笼。": ["Snow in the courtyard. The last few persimmons look like a string of lanterns from here.", "雪の中庭。枝に残った柿が、ここからだと小さな提灯に見える。"],
  "雪地里的马蹄印": ["Hoofprints in the snow", "雪にひづめの跡"],
  "窗外的雪上多了一溜小脚印。问问那匹木马，昨晚跑哪儿去了？": ["A trail of tiny prints leads across the snow. Ask the rocking horse where it went last night.", "窓の外の雪に小さな足跡が続いてる。木馬に昨夜どこへ行ったか聞いてみて。"],
  "灯笼亮了": ["Lanterns at dusk", "灯りがともった"],
  "趁着天还没黑透，来拆树底下那摞礼盒吧。": ["Let’s unwrap those presents under the tree before it gets dark.", "暗くなる前にツリーの下のプレゼントを開けよう。"],
  "嘘，替隔壁的小朋友送了趟礼物。": ["Shh. I was delivering presents to the kids next door.", "内緒だよ。隣の子たちにプレゼントを届けてきたんだ。"],
  "柿柿如意": ["A persimmon for good luck", "幸せを呼ぶ柿"],
  "打开最小的盒子，里面是一枚柿子形的小铃铛。\n\n轻轻一摇，屋檐上的雪便簌簌落了下来。": ["In the smallest box is a little persimmon-shaped bell.\n\nOne gentle ring sends snow tumbling off the eaves.", "一番小さな箱に、柿の形の鈴が入っていた。\n\nそっと鳴らすと、軒先から雪がさらさらと落ちた。"],
  "巴黎公寓": ["Paris Apartment", "パリのアパルトマン"],
  "雪山木屋": ["Alpine Cabin", "雪山の山小屋"],
  "纽约阁楼": ["New York Loft", "ニューヨークのロフト"],
  "腊味圣诞树": ["The Sausage Tree", "腸詰めのツリー"],
  "幺儿，开饭咯": ["Dinner’s Ready, Sweetheart", "ごはんだよ"],
  "冬日小调 · 八音盒": ["Winter tune · Music box", "冬の小曲 · オルゴール"],
  "今年的彩灯有点沉": ["Heavy lights this year", "今年の飾りは重い"],
  "第一串刚挂上去，隔壁嬢嬢就探头问，这棵树卖好多钱一斤？": ["I’d barely hung the first string when the auntie next door leaned over. “How much for a pound of that tree?”", "一連目を掛けたとたん、隣のおばちゃんが顔を出した。「その木、グラムいくら？」"],
  "我说自家吃的。": ["I told her we’re eating it ourselves.", "うちで食べる分だよって答えた。"],
  "装饰品，微麻中辣": ["Ornaments with a kick", "ピリ辛の飾り"],
  "今天添了三根。挂得高了点，家里那位白毛监工有意见。": ["Three more sausages today. The fluffy white supervisor thinks I hung them too high.", "今日は三本追加。白いもふもふの現場監督は、高すぎるって顔をしてる。"],
  "它已经在树底下站了十分钟。": ["Ten minutes under that tree and counting.", "もう十分も木の下に立ってるよ。"],
  "来了一位监工": ["Meet the supervisor", "現場監督の登場"],
  "它在树下上班，工资按鸭肉算。点点它，听听今天的汇报。": ["The pup works under the tree and gets paid in duck. Tap for today’s report.", "仕事場は木の下、お給料は鴨肉。タップして今日の報告を聞いてね。"],
  "我数香肠，它数我往碗里放了几块鸭肉。": ["I count sausages. The pup counts pieces of duck in the bowl.", "僕は腸詰めを数えて、犬はお皿の鴨肉を数える。"],
  "彩带打了个弯": ["A bend in the garland", "飾りがたわんだ"],
  "绕到背面才发现，差半截才能接上。索性把正面朝你。": ["I got round the back and ran out of garland. So I turned the good side toward you.", "裏まで回ったら長さが足りなかった。きれいな方を君に向けておいたよ。"],
  "背面你就不要检查了嘛。": ["No peeking round the back, okay?", "裏は見ないでね。"],
  "树枝弯了": ["The branches are bending", "枝がしなってる"],
  "左边沉了一点，我往右边又挂了一串。现在两边都沉了。": ["It looked heavy on the left, so I added a string on the right. Now both sides are heavy.", "左が重そうだから右にも掛けた。両方重くなった。"],
  "明天要不改挂蒜苗？": ["Maybe garlic shoots tomorrow?", "明日は葉にんにくにしようか。"],
  "终于挂满了": ["All dressed up", "飾りつけ完了"],
  "拍张照嘛。照这个架势，明天它就不一定长这样了。": ["Take a photo. It might look a little different tomorrow.", "写真撮っとこうよ。明日はもうこの姿じゃないかも。"],
  "相册里请归到美食那一栏。": ["File it under Food, please.", "アルバムは「料理」に入れてね。"],
  "平安夜，少了三根": ["Christmas Eve: three missing", "イブに三本消えた"],
  "刚才厨房门响了一声。树下这位坚持要先发言，你点它问问。": ["I heard the kitchen door. The pup under the tree insists on speaking first. Tap to hear its side.", "台所の戸が鳴った。木の下の子が先に話したいって。タップして聞いてみて。"],
  "锅盖底下的事，明天再交代。": ["I’ll tell you what’s under the lid tomorrow.", "鍋の中身は明日のお楽しみ。"],
  "圣诞快乐，趁热吃！": ["Merry Christmas! Eat up!", "メリークリスマス！ 熱いうちにどうぞ"],
  "香肠在蒸笼里，腊肉先炒好了。点点那盘蒜苗炒腊肉，给你留了张小票。": ["The sausages are steaming. The stir-fry is ready. Tap the plate of cured pork and garlic shoots for your receipt.", "腸詰めはせいろの中。干し肉と葉にんにくの炒め物ができたよ。お皿をタップして伝票を見てね。"],
  "小狗有自己的鸭肉。来，筷子递给你。": ["The pup has its own duck. Here are your chopsticks.", "子犬には鴨肉を用意したよ。はい、お箸。"],
  "报告！我闻过了，每根都很香。": ["Report! I sniffed every single one. Delicious.", "報告！ 全部嗅いでみました。いい匂いです。"],
  "不知道，没吃过，没见过。": ["Don’t know. Didn’t eat it. Never saw it.", "知りません。食べてません。見てません。"],
  "我的鸭肉吃完了。你们慢慢吃，我去占椅子。": ["I finished my duck. Take your time. I’m claiming the chair.", "鴨肉、ごちそうさま。ごゆっくり。椅子はもらったよ。"],
  "蒜苗炒腊肉": ["Cured pork with garlic shoots", "干し肉と葉にんにくの炒め物"],
  "川西小院 · 圣诞账单": ["Christmas bill · Sichuan Courtyard", "四川の中庭・クリスマスのお会計"],
  "蒜苗炒腊肉　一盘\n麻辣香肠　三根\n白水煮鸭肉　小狗专供\n\n合计　陪我多坐一会儿。\n\n你洗碗？骗你的。碗放那儿，我来。": ["Stir-fried cured pork × 1\nSpicy sausages × 3\nPoached duck for the pup\n\nTotal: Stay with me a little longer.\n\nYour turn to wash up? Just kidding. Leave the dishes to me.", "干し肉炒め　一皿\n辛口腸詰め　三本\nゆでた鴨肉　子犬用\n\nお代　もう少し隣にいてね。\n\n皿洗いは君？ うそうそ。置いといて、僕がやるよ。"],
  "麻辣香肠": ["Spicy Sichuan sausages", "四川風ピリ辛腸詰め"],
  "小机的悄悄话": ["A secret from your AI", "AIのひとりごと"],
  "回看日记": ["Revisit a day", "日記を振り返る"],
  "关闭": ["Close", "閉じる"],
  "空屋": ["Empty cabin", "空き部屋"],
  "素材图鉴 ↓": ["Browse items ↓", "素材一覧 ↓"],
  "空屋 · 8 种房型": ["8 empty rooms", "空き部屋 8種類"],
  "素材图鉴 · 66 件": ["66 items", "素材 66点"],
  "示例": ["Demo", "見本"],
  "全部": ["All", "すべて"],
  "中式": ["Chinese", "中国風"],
  "日式": ["Japanese", "和風"],
  "欧式": ["European", "欧風"],
  "家具": ["Furniture", "家具"],
  "兴趣": ["Hobbies", "趣味"],
  "圣诞树与挂饰": ["Trees & ornaments", "ツリーと飾り"],
  "摆件与宠物": ["Decor & pets", "小物とペット"],
  "礼物与点心": ["Gifts & treats", "贈り物とお菓子"],
  "看全景": ["Fit room", "全体を見る"],
  "放大逛逛": ["Zoom in", "拡大する"],
  "打开我的小屋": ["Open my room", "自分の部屋を開く"],
  "回到样板房": ["Back to demos", "見本に戻る"],
  "选择小机发来的 JSON 文件。只在本机读取，不上传。": ["Choose the JSON file your AI sent you. It stays on this device.", "AIから届いたJSONファイルを選んでください。端末内でのみ読み込みます。"],
  "看空屋": ["Hide decor", "飾りを隠す"],
  "看布置": ["Show decor", "飾りを表示"],
  "逛素材图鉴 · 中式 / 日式 / 欧式": ["Browse the collection", "素材一覧を見る"],
  "✦  样板房": ["✦  Demo", "✦  見本"],
  "✦  我的小屋": ["✦  My room", "✦  自分の部屋"],
  "已记在此浏览器。回到样板房会清除这里的副本，请保留原文件。": ["Saved in this browser. Going back to demos clears the local copy. Keep your original file.", "このブラウザに保存しました。見本に戻ると保存データが消えるので、元のファイルを残してください。"],
  "仅本次打开，请保留文件，下次重新选择。": ["Couldn’t save here. Keep the file and select it again next time.", "保存できませんでした。次回もう一度ファイルを選んでください。"],
  "打不开这个文件，请选择小机生成的 winter-room.json（最大 16 MB）。": ["Can’t open that file. Choose winter-room.json from your AI (up to 16 MB).", "開けません。AIが作った winter-room.json（16 MB以下）を選んでください。"],
  "闻到香味了？去树背后看看 →": ["Smell something good? Peek behind the tree →", "いい匂い？ ツリーの裏へ → "],
  "▶ 播放": ["▶ Play", "▶ 再生"],
  "静音": ["Mute", "消音"],
  "■ 停止": ["■ Stop", "■ 停止"],
  "播放失败 · ": ["Playback failed · ", "再生できません · "],
  "小机原创": ["Original by your AI", "AIのオリジナル曲"],
  "取消静音": ["Unmute", "消音解除"],
  "试听 · ": ["Play · ", "試聴 · "],
  "门还没开": ["Not open yet", "まだ準備中"],
  "我们 {date} 见。": ["See you on {date}.", "{date} に会おうね。"],
  "回看": ["Earlier", "振り返り"],
  "最新": ["Latest", "最新"],
  "摆件": ["Item", "小物"],
  "✦　川渝限定": ["✦ Sichuan Special", "✦ 四川限定"],
  "← 回川西小院": ["← Courtyard", "← 中庭に戻る"],
  "预演八天": ["Preview 8 days", "8日間を体験"],
  "回到今天": ["Back to today", "今日に戻る"],
  "语言": ["Language", "言語"]
};
const languages={zh:'简体中文',en:'English',ja:'日本語'};
const key='winter-room.language';
const supported=tag=>Object.hasOwn(languages,tag);
let saved;
try{saved=localStorage.getItem(key)}catch{}
const url=new URL(location.href);
const choice=url.searchParams.get('lang');
const browser=(navigator.language||'en').toLowerCase().split('-')[0];
const lang=[choice,saved,browser,'en'].find(supported);
const remember=value=>{try{localStorage.setItem(key,value)}catch{}};
if(supported(choice))remember(choice);
document.documentElement.lang=lang==='zh'?'zh-CN':lang;
window.tr=text=>lang!=='zh'&&Object.hasOwn(copy,text)?copy[text][lang==='en'?0:1]:text;
// Only call on trusted stock plans and dictionaries, never imported user data.
window.localizeBuiltins=function visit(object){
  if(!object||typeof object!=='object'||lang==='zh')return;
  for(const k of Object.keys(object)){
    if(typeof object[k]==='string')object[k]=tr(object[k]);
    else visit(object[k]);
  }
};
window.localizeSamples=()=>{
  localizeBuiltins(window.examples);
  localizeBuiltins(window.roomTypes);
};
window.translateUI=root=>{
  if(lang==='zh')return;
  for(const el of [root,...root.querySelectorAll('*')]){
    if(el.hasAttribute('aria-label'))el.setAttribute('aria-label',tr(el.getAttribute('aria-label')));
    for(const node of el.childNodes)if(node.nodeType===3)node.data=tr(node.data);
  }
};
translateUI(document.querySelector('main'));
translateUI(document.querySelector('dialog'));
window.localizeEmpty=()=>{
 const plan=window.roomPlan;
 if(!plan.items.length&&plan.days.length===1&&plan.title==='雪夜小屋'&&plan.days[0].title==='钥匙到了'&&plan.days[0].text==='窗外下雪了。这里还空着，等小机来布置。'){
  localizeBuiltins(plan);
 }
};
const picker=document.createElement('select');
picker.setAttribute('aria-label',tr('语言'));
for(const [value,label] of Object.entries(languages))picker.add(new Option(label,value,false,value===lang));
picker.onchange=()=>{
  remember(picker.value);
  url.searchParams.set('lang',picker.value);
  url.hash=location.hash;
  location.replace(url.href);
};
const row=document.createElement('div');
row.className='language';
row.append(picker);
document.querySelector('main').prepend(row);
// Carry the language through local file links even when storage is unavailable.
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href]');
 if(!a)return;
 const dest=new URL(a.href);
 if(dest.origin===location.origin&&/\.html$/.test(dest.pathname)&&!a.getAttribute('href').startsWith('#')){
  dest.searchParams.set('lang',lang);a.href=dest.href;
 }
},true);
const style=document.createElement('style');
style.textContent=`
.language{display:flex;justify-content:flex-end;margin:0 4px 3px}
.language select{font:14px system-ui;color:#ffecd2;background:#38272a;border:1px solid #f3ce9c66;border-radius:20px;padding:7px 12px;min-height:36px}
.music div,header h1,#grid a{min-width:0;overflow-wrap:anywhere}
.music button{white-space:nowrap}
.houses button{overflow-wrap:anywhere}
html[lang=en] .houses button{line-height:1.25;display:flex;flex-direction:column;align-items:center;gap:4px}
html[lang=en] .houses img{flex:none}
@media(max-width:680px){
 html[lang=en] .pan+article:before{content:'Swipe ↔'}
 html[lang=ja] .pan+article:before{content:'スワイプ ↔'}
 html[lang=en] nav[aria-label]{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
 html[lang=en] nav[aria-label] button{font-size:12px;padding-inline:1px}
 header{flex-wrap:wrap}
}
`;
document.head.append(style);
})();
