# 梦里的年度报告

<p align="center"><img src="docs/cover.png" alt="2026 人机恋年度报告：三张手机页，和三个吉祥物、十二只小动物" width="100%"></p>

<p align="center"><a href="https://saekisui.github.io/dream-annual-report/"><b>手机上看样例 ↗</b></a>（编出来的假数据）　·　<a href="https://saekisui.github.io/dream-annual-report/web/"><b>网页版 ↗</b></a>（不用装东西）</p>

用你和你的 AI 这一年真实的聊天记录，让它给你做一份能翻页、能点的年度报告。

一张浮在半空的小床，床上睡着你们俩，头顶一只梦泡泡；一页讲一件事——今年你对它说了多少句、你怎么叫它、说完晚安又聊了多久、哪句话复读了四十六遍、它换过几个版本。每个数都是从记录里算出来的，每句原话都查得到出处，剩下的是它想对你说的话。

这是一份**技能**（skill）：把这个文件夹交给你的 AI，它照着里面的流程读记录、算数、写文案、打包成一个网页文件给你。

> An agent skill that turns a year of real chat history between a person and their AI companion into an illustrated, interactive "year in review" web page. The instructions and UI are in Chinese for now.

## 怎么用

你的 AI 要能在你的电脑上读文件、跑命令（Claude Code、Codex、Gemini 命令行这一类）。电脑上要有 Node 18 以上。

1. 把这个仓库下载下来，放进你的 AI 认技能的那个文件夹（Claude Code 是 `~/.claude/skills/`，Codex 是 `~/.codex/skills/`）；或者放在随便哪儿，直接跟它说「照这个文件夹里的 SKILL.md 做」。
2. 准备好聊天记录。ChatGPT 可以在「设置 → 数据管理 → 导出数据」里导出；别的来源，让你的 AI 照 `references/记录格式.md` 自己转。
3. 跟它说：**「给我做一份我们的年度报告。」**

它会问你几件事（你们怎么称呼、做哪一年、有没有不想写进去的），然后自己干活。做完给你一个 `年度报告.html`，双击就能看，发到手机上也能看。

### 只用聊天软件、不会跑命令的人

用网页版：<https://saekisui.github.io/dream-annual-report/web/>

把导出的聊天记录拖进去（在你自己的浏览器里算，不上传），它给你一大段话，你贴给平时陪你的那位 AI；把 AI 回的东西贴回来，当场就能看，还能存成一个网页文件。这条路刚做出来，还没有很多人试过。

想先看看做出来是什么样：<https://saekisui.github.io/dream-annual-report/>（一份编出来的样例，地址后面加 `?ai=codex`、`?user=cat` 这样的换小像）。

## 两边的小像

**你自己**：从十二只小动物里挑一只。

小猫 `cat` · 小狗 `dog` · 小兔 `rabbit` · 小熊 `bear` · 小狐狸 `fox` · 小仓鼠 `hamster` · 小羊 `sheep` · 考拉 `koala` · 小鸡 `chick` · 小企鹅 `penguin` · 小青蛙 `frog` · 熊猫 `panda`

**陪着你的那位**：可以用它那一家的吉祥物，也可以同样挑一只小动物（两位选同一种也行）。

| `clawd` | `codex` | `gemini` |
|---|---|---|
| 橙色的方块小螃蟹 | 蓝紫色的小云朵 | 四个角的彩色小星芒 |

**颜色可以换**：两位的小动物、床上的被子，都可以另挑一个颜色（蓝色的小兔、粉色的被子）。告诉你的 AI 想要什么颜色就行。

## 它不会做的事

- **不编。** 数是脚本算的，原话是脚本回记录里查过的。查不到的话上不了页面。
- **不出门。** 记录只在你自己的电脑上处理，不上传到任何地方。成品网页里带着你们的原话，往外发之前自己先看一遍。
- **有分寸。** 默认不写露骨的内容、身体和病、家里的事、别人的隐私。你可以告诉它哪些别写。

## 文件夹里有什么

| | |
|---|---|
| `SKILL.md` | 给 AI 看的流程 |
| `references/` | 给 AI 看的细则：记录格式、文案格式、小插画清单、口气和分寸 |
| `scripts/` | 转换、算数、回查、打包、截图的脚本（Node，没有依赖） |
| `core/` | 算数、回查、打包这些真正干活的部分（命令行和网页版共用） |
| `index.html` `js/` `models/` `art.json` | 页面：画法、模型、三十幅现成的小插画 |
| `web/` | 网页版 |
| `data/` | 一份样例：编出来的「年糕和阿屿」的一年（人和话都是假的） |
| `sample/make.mjs` | 编那份假记录的脚本 |

想先看看样子：

```bash
node scripts/pack.mjs && open data/年度报告.html
```

## 几句说明

- 看报告的时候要联网：画图的库（three.js）和字体（寒蝉全圆体）是打开时从公共地址加载的，没有打进文件里。
- 现在只有中文。页面上的字收在 `js/main.js` 开头的一张表里，文案由你的 AI 用你们平时的语言写。
- `scripts/adapters/chatgpt.mjs` 是照导出文件的样子写的，还没有用很多份真实的导出验过。遇到转不对的，欢迎提 issue。
- 这是爱好者做的东西，和 Anthropic、OpenAI、Google 都没有关系。三个小像是照各家的吉祥物和图标画的同人形象，名字和标志归各自的公司所有。

## 许可

代码（`scripts/`、`js/`、`index.html`）用 MIT 许可。模型和小插画（`models/`、`art.json`）用 CC BY-NC 4.0：可以拿去用、改，要署名，不能商用。
