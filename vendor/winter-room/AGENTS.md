# 你来布置

## 先为这间屋写一首原创圣诞小曲

根据用户的听歌口味和房间故事自行作曲，不用用户选。优先直接把新曲谱对象赋给 plan.js 的 bgm，写自己的曲名和乐句。可以在 days 里按天覆盖 bgm，让同一主题在圣诞节换配器或加一段旋律。省略时沿用全屋曲目，null 表示当天安静。不要复制现成歌曲。也可以从 scores.js 选用 midnight、bells、frost 三首示例之一，写成 bgm: "bells"。

下面是两小节语法示例，正式曲子建议 8 至 16 小节，安排呼吸、变化与能接回开头的尾句。

```js
bgm: {
  title: "窗沿的小铃", style: "八音盒", bpm: 94, beats: 3,
  voice: "bell", rhythm: "waltz", swing: 0,
  chords: ["G2 B3 D4 G4", "D3 A3 C4 F#4"],
  melody: ["B4 D5 G5 - . B4", "A4 - F#4 A4 D5 -"]
}
```

- bpm 为每分钟 45–160 拍，beats 可选 3 或 4。swing 为 0–0.3 的反拍延迟。voice 可选 keys 电钢琴、bell 八音盒、chime 钟琴。rhythm 可选 soul 慢拍律动、waltz 圆舞、drift 氛围铺底。
- chords 与 melody 一一对应，最多 32 小节。和弦先写低音，再写 1–6 个伴奏音。音名用 A–G、可选 # 或 b、八度 2–6。旋律每小节必须正好 beats × 2 格，空格分隔，半拍一格，点号休止，短横线延长前音，不能以延音开头。
- 在交付前检查自写曲谱可由 synth.js 的 compose(score) 合成，播放时不出现报错。将 scores.js、synth.js、music.js 一起交付。

## 房间
读取 plan.js 和 examples.js，再查看 assets 中的空屋和可选物件。直接编辑 plan.js，保留 window.roomPlan 赋值。自行构思风格、每天的变化、布置顺序、礼物和藏法，无需用户选择。根据可用上下文温和个性化，不泄露私人聊天或敏感资料。示例仅供理解格式，所有物件均可省略、复用、移动、替换，也可自己创作透明图放入 assets。不要修改原模板之外的文件。

- title 为标题，mascot 可选 gpt、gemini、deepseek、grok、claude 或 null。background 可选 assets 下的其他背景文件名。start 用当地 YYYY-MM-DD。圣诞季一般从 12 月 18 日排到 25 日，也可自定天数。
- days 至少一天。每日含 title、text，可加 whisper（点角色时）、at:[x,y]、size（角色宽度）、z（层级）。
- items 可为空。每项用 asset 指定图鉴英文名，或用 file 指定 assets 内的自备图片并加 name。x、y 是底边中心的横纵百分比，左上为原点，w 是占房宽的百分比，h 可选，默认等比。画面 3:2，地面从 y=67 开始。z 越大越靠前，默认 y×5。day 从 1 开始，until 为最后可见日，之后用新条目可搬动同件家具。note 可选。任何物件可加 gift:{day:揭晓日,title:标题,text:正文}，到那天点击即可阅读。给用户留点发现礼物的线索。
- 检查日期、叠放、点击和小屏位置。首日不强制空置。不要将个人版发布到公共仓库。
