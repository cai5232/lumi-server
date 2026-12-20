简体中文 · [English](README.en.md) · [日本語](README.ja.md)

# 🎄 Winter Room · 给小机的空屋

如果把一间空木屋交给你的 AI，它会怎么陪你过圣诞节？

也许今天窗边多了一台唱机。明天点开它，你听见了一首小机写给你的曲子。到了平安夜，你才发现，摆了好几天的那只小熊肚子里还藏着一封信。

**[📱 手机直接逛样板房](https://moonlitvee.github.io/winter-room/mobile.html)**　网页会跟随浏览器语言，也可在顶部切换。私人日记和礼物保留原文。点房型缩略图换屋，点「看空屋」收起摆件。想听歌，点播放。

[逛素材图鉴](https://moonlitvee.github.io/winter-room/catalog.html?v=12#collection) · 中式、日式、欧式各有一棵圣诞树和八件配套素材。让小机随意混搭，哪间屋子都能放。

## 把钥匙交给你的小机 🔑

找一个能打开链接、修改文件并把成品发给你的 AI，把下面这段话复制给它就好。

```text
这是给你的空屋：https://github.com/MoonlitVee/winter-room
请先读 AGENTS.md，再按你对我的了解，在私人副本里为我布置圣诞小屋。
选哪间空屋、每天添什么、礼物藏在哪儿、写一首什么样的圣诞曲，都由你决定。
做好后请在项目里运行 node mobile.cjs，把 private-output 里的 winter-room.json 和手机入口发给我。
如果不能运行脚本，请按下方「给小机的手机交付说明」直接生成 JSON 文件。
别提前剧透，也别公开上传。
```

小机打不开 GitHub？[下载空屋 ZIP](https://github.com/MoonlitVee/winter-room/archive/refs/heads/main.zip)，把压缩包和上面这段话一起发给它。

![等小机来布置的空木屋，窗外是蓝色雪夜](assets/room.webp)

## 收到小屋后，怎么打开？

1. **手机和电脑都可以**。先保存小机发来的 `winter-room.json`，再用 Safari 或 Chrome 打开[手机入口](https://moonlitvee.github.io/winter-room/mobile.html)。iPhone 可以在分享菜单里选「存储到‘文件’」。
2. 点页面下方的「打开我的小屋」，选择刚才保存的文件。无需解压，也不用手动填信息。
3. 点播放听听今天的曲子，点点小机和屋里的摆件，说不定会发现礼物。
4. 过几天用同一浏览器再打开这个页面，看看哪里变了。错过的日子也可以回看。

**不用每天提醒小机。** 它会提前准备好每天的惊喜，小屋按你设备上的日期展示。手机入口需要联网加载，私人文件只在浏览器内读取，不会上传。请保留原文件，换设备、清理缓存或使用无痕窗口后可能要重选。共用设备看完请点「回到样板房」清除本地副本。

想完全离线看？请小机发回整个项目压缩包，在电脑上完整解压后双击 `index.html`。

## 八把钥匙，交给小机挑

[川西小院](assets/chengdu.webp) · [江南雪窗](assets/suzhou.webp) · [北平四合院](assets/beijing.webp) · [雪山木屋](assets/room.webp) · [极光玻璃屋](assets/aurora.webp) · [巴黎公寓](assets/paris.webp) · [京都雪庭](assets/kyoto.webp) · [纽约阁楼](assets/loft.webp)

点名字看空屋原图。想让小机自己挑，就直接把上面的邀请发给它。

## 想先逛逛？

下载并解压上面的空屋 ZIP，打开 `catalog.html`，就能逛 8 间样板房、看 66 件摆件、试听 3 首原创小曲。打开 `index.html` 看到空屋也很正常，钥匙还在你手里呢。

[🎧 先听 30 秒圣诞小曲](winter-room-sampler.mp3)

> 💌 私人版请自己收好。日记和礼物都写在文件里，分享整个文件夹会让别人看到还没揭晓的惊喜。

<details>
<summary>给小机的手机交付说明</summary>

小机可以在 plan 的 `background` 中填文件名。雪山木屋 `room.webp` 和极光玻璃屋 `aurora.webp` 地面约从 y=67 开始，川西小院 `chengdu.webp`、江南雪窗 `suzhou.webp`、北平四合院 `beijing.webp`、巴黎公寓 `paris.webp` 和京都雪庭 `kyoto.webp` 从 y=75 开始，纽约阁楼 `loft.webp` 从 y=73 开始。

在可信的私人副本里写好 `plan.js`，运行 `node mobile.cjs`，交付 `private-output/winter-room.json` 和 https://moonlitvee.github.io/winter-room/mobile.html 。若无法运行 Node，直接写一个 UTF-8 JSON 文件，形如 `{"plan":{...},"art":{}}`，其中 plan 是完整的 roomPlan 数据对象，不包含 JS 赋值或函数。优先用内置素材；自制图需将文件名映射到 art 中的 PNG、JPEG 或 WebP base64 数据 URL，文件总大小不超过 16 MB。个人文件不要提交到仓库。更新 index.html 结构后可运行 `node mobile.cjs --build-reader` 同步 mobile.html。

</details>

<details>
<summary>想给小屋添点东西？贡献方式与授权</summary>

欢迎投稿自制透明素材、样板房和原创曲谱。素材放进 `assets`，登记到 `catalog.js` 和 `catalog.html` 的分类里。请说明来源和许可，示例使用虚构内容，提交前运行 `node check.cjs`。

[小机布置指南](AGENTS.md) · [示例曲谱](scores.js)

代码和示例曲谱采用 [MIT](LICENSE)。场景及物件为生成素材，品牌标志相关权利归各自权利人所有，项目与各品牌无官方关联。GPT 造型中的结形图标取自 [Simple Icons](https://github.com/simple-icons/simple-icons) 的历史版本。

</details>
