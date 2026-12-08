# 提示词管理（SDK 0.3.330）

实现基于仓库锁定和线上使用的 `@anthropic-ai/claude-agent-sdk@0.3.330`，不升级 SDK。入口：iOS 设置 → 提示词管理。仅对 CC Harness 的正常聊天和自主唤醒生效；API 直连及辅助摘要请求不改动。

| 分类 | 实际机制 | 加载时机 |
| --- | --- | --- |
| System Prompt | `options.systemPrompt={type:'custom',prompt,snapshot:false}`；原有完整可编辑原文 | 下次 query，包括原 session 的 resume |
| Output Styles | `.claude/output-styles/lumi-managed-style.md` + `settings.outputStyle` | 下次 SDK 进程启动/恢复；0.3.330 实测为 messages 中的附加指令上下文 |
| CLAUDE.md | 根 CLAUDE.md 原生 `@` 导入独立 `prompts/lumi-user-claude.md` | `settingSources:['project']` 启动/恢复加载；messages 原生提醒 |
| Rules | `.claude/rules/lumi-managed.md` | 启动/恢复；支持正文中原生 paths frontmatter，路径规则需对应文件访问才可能触发 |
| Skills | `.claude/skills/<名称>/SKILL.md` + `options.skills` + 原生 `Skill` 工具 | 元数据启动加载，正文在模型调用 Skill 时加载 |
| Hooks | 原生 `options.hooks` 的 `hookSpecificOutput.additionalContext` | 所选 UserPromptSubmit / SessionStart / PostToolUse 事件 |
| Persona | 非原生分类；通过原生 UserPromptSubmit Hook 注入自定义文本模块 | 每个用户提交轮次，包括自主唤醒 |

Hooks 入口管理文字，不运行用户 Shell/JS。Skills 此版本提供单个独立技能，前端分别编辑名称、描述和正文；后端生成 frontmatter，拒绝内联 Shell 预处理，不开放 Read/Bash，只允许调用配置的技能。SDK 0.3.330 实测要求技能目录与调用名称一致；重命名时只移除本模块上次生成的技能文件。SDK 既有工具、Stop、PreToolUse、PreCompact、PostCompact 保护仍保留。技能的文件/脚本依赖不在本入口范围内。

## 原文、持久化与生效

现有 `chat-persona.json` 仍为 System Prompt 正文唯一来源，原系统提示词未拆分、删改、迁移到其他分类。不再自动生成或引用重复的人设项目指令；工作目录中旧的 `prompts/effective-persona.md` 生成文件在下次请求准备时移除，System Prompt 原文及独立分类不受影响。已有 Session 中的历史副本保留，不为此重建会话或改写历史。首次初始化额外保存逐字原文至 `/data/prompt-modules/original-system-prompt.txt`，只创建一次。新增模块保存在同目录 `modules.json`；文件权限 0600，目录 0700。模块独立版本哈希校验，旧版本保存返回 409；已认证的配置 API 禁止 HTTP 缓存，旧系统提示词 API 保留兼容。

新增分类默认关闭且内容为空，System Prompt 保持启用；关闭保留草稿。仅在点击保存后更改服务器状态。配置保存不发模型请求、不碰会话和历史文件。下次对应 query 在锁内生成原生文件，只改发生变化的自有文件，不更新未变文件的时间戳，不读取全局用户配置。关闭 System 仅停止其可编辑部分的后续注入，原有系统功能协议继续保留。

原有同一 session 恢复机制不变；仅既有应用压缩机制可以换窗。关闭模块不能抹掉已进入历史的指令，意图修改静态指令后相关缓存前缀可能重新建立。全部新模块关闭时 system、tools、skills、设置及旧 CLAUDE.md 字节保持原有行为；关闭模块的草稿修改不改变有效配置哈希。保温发现有效配置已变时跳过旧快照，等下一次正常请求应用新配置，不增加额外收费请求。

## 验证

`node scripts/probe-native-prompts.mjs` 使用真实安装的 SDK、隔离临时工作区及本地 Anthropic 模拟服务，禁止非必要流量，使用无效测试 Key，不接真实供应商。验证 System、Output Styles、CLAUDE.md、Rules、Hook 的实际线上请求位置、Skill 元数据及按需正文。更改 Rules 后 resume 同一个 session，验证新规则加载，最终清除测试工作区。

`node --test test/prompt-modules.test.js test/harness-runtime.test.js test/harness-wake-cache-flow.test.js test/harness-chat-flow.test.js test/manual-context-compaction.test.js test/prompt-files.test.js` 覆盖原文逐字保留、独立保存与冲突、默认前缀不变、原生文件、启停、权限、辅助作用域隔离、配置 API，以及现有聊天/记忆/MCP/压缩/唤醒回归。不以模拟 token 数字声称真实供应商缓存命中；线上不发送付费测试请求。

## 官方资料

- https://code.claude.com/docs/en/agent-sdk/modifying-system-prompts
- https://code.claude.com/docs/en/output-styles
- https://code.claude.com/docs/en/agent-sdk/skills
- https://code.claude.com/docs/en/memory

这些文档会持续更新；本实现优先依据已安装 0.3.330 的 SDK 类型和隔离实测，而不是把新版本能力当成当前版本已有能力。

## 最终请求日志

SDK HTTP 请求在本地回环接口处捕获，由后端按固定的原上游地址逐字节转发。认证信息只用于转发，不记录认证头；现有图片二进制省略规则继续生效。真实 SDK 在完成原生指令组装后才经过此出口，所以日志正文包含 SDK 实际生成的 system/messages/tools/cache_control 等字段。单次聊天的工具续轮、SDK 重试分别记录顺序、状态和正文，不将合并用量误称为一次 HTTP 请求。转发器自身不重试、不修改正文、不改变原 session 或功能路由。

新日志的 `requestJSON.source` 为 `sdk_upstream_http`，各实际请求位于 `requests[].body`。捕获不到上游请求时明确标为 `application_input_only`，不会拿前置输入冒充最终请求。已发生的旧日志无法补录，手机端会提示其为 SDK 前置输入。新手机端可分别展开每次上游完整 JSON。大于 2 MB 的详情持久保存在原日志目录中，不常驻详情内存缓存。

本地真实 SDK 探针验证捕获正文与模拟上游实际收到的正文一致，并包含 CLAUDE.md、Rules、Output Styles 和 Hook；回归另覆盖长文本不截断、图片和认证信息省略、SSE、502及无额外重试。不主动向真实模型发送收费测试请求。

## 分类展开与标签说明

手机请求详情先 GET `/v1/usage/requests/:id/sections` 读取小型分类目录，展开时才 GET `.../sections/:sectionID`。正文预先分类持久化，旧详情首次读取时生成分类。系统指令、SDK 附加指令、历史、当前消息、工具与其他参数保留原字段及消息/内容块索引，不截断正文，也不再让手机在打开页面时解析多轮完整大 JSON。原始详情 API 保留兼容。

设置 → 提示词管理 → 标签与工具说明提供 16 个既有功能说明入口。它们属于应用追加到 System Prompt 尾部的说明，不冒充 SDK 原生分类。默认逐字使用原有 Markdown/常量；只有用户保存的项目写入 `tag-prompt-<id>.json`。支持独立版本校验、持久化以及载入原始说明作为草稿再保存。正常聊天与自主唤醒下一轮读取，标签解析器、工具 schema/权限、辅助压缩提示词、记忆接口均不改。保存不会清空或重建 session；有意修改静态正文可能重新建立对应缓存。
