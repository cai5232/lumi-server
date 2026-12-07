# Anti-baguwen 接入

来源：[K1ssmytear/LoveNest/anti-baguwen](https://github.com/K1ssmytear/LoveNest/tree/main/anti-baguwen)。版权 © 2026 小糍粑（K1ssmytear），CC BY-NC-SA 4.0。用于当前个人陪伴应用；上游完整说明、脚本、规则和许可证保存在 `vendor/anti-baguwen`。适配文件同样标注 CC BY-NC-SA 4.0。`UPSTREAM.json` 记录七个原文件的 Git blob SHA，测试校验原字节未改动。

## 实际机制

- SDK `UserPromptSubmit`：每轮通过 `additionalContext` 注入口吻清单，不重写原 System Prompt、人格或历史，不重建主 Session。合并保留用户原有原生 Hooks。
- SDK `Stop`：调用本地 Python 标准库适配器，直接使用上游 `banned_check.py` 和 `banned_words.json` 的 52 条规则。保留引号、代码、路径、机制讨论模式和各条规则例外。
- 检查聊天、自主唤醒、通话正文；先去掉言屿自己的隐藏思考、内部记忆和工具数据，语音稿作为可见输出检查。摘要压缩等辅助任务不加载口吻清单或检查器。
- 每次请求最多拦两次，第三次仍命中放行并记录规则 ID；检查器异常或超时同样放行。这是上游的有限重写与容错行为，不保证每条输出完全没有口癖。
- 原禁催睡 Hook 先检查，继续保持其独立的严格交付校验。两者均可阻止已完成工具在重写时被重复执行。
- 草稿检查完才交付，丢弃被拒草稿，保留独立的内部记忆片段。第三次允许的版本即使与被拒草稿相同，也会正常交付。

不额外启动审稿模型。命中时由同一个 SDK Session 重写，因此会增加该轮等待时间和上游 token 用量。正常回复只有一次生成；每轮额外口吻清单会占用少量上下文，预算估算已计入。

## 编辑和关闭

设置 → 提示词管理 → 标签与工具说明 → 编辑标签与工具介绍 → 防八股口吻清单。

复用版本冲突保护、持久化和原文恢复接口 `/v1/settings/tag-prompts/anti-baguwen-tone`。独立文件为 `tag-prompt-anti-baguwen-tone.json`，保存后下一轮加载。此处修改的是清单正文，上游禁词规则表保持原样；两层各自独立。

`LUMI_ANTI_BAGUWEN_ENABLED=false` 关闭后续注入和检查；默认开启，不从旧历史移除已经注入的内容。运行时状态的 `harness.antiBaguwen` 及请求诊断中的 `antiBaguwen` 显示启用状态、检查/重写次数、异常次数和规则 ID，不记录额外的聊天片段。第三次放行日志仅记录规则 ID。

本适配器不写用户主机的 `~/.claude`，也不扫描整个 SDK transcript；每轮计数与草稿记录留在当前请求内。Python 子进程仅继承运行所需的路径、区域和用户目录变量，不继承 API Key 或业务凭据。

## 验证

上游自测：52 条规则、239 句、失败 0 句。另测试引号/代码例外、隐藏文本、可编辑清单、两次上限、故障放行；真实 SDK 配合本地模拟上游验证原生注入、同 Session 重写、拒绝草稿不泄漏、第三次相同文案仍可交付、禁催睡兼容及工具不会重复执行。回归覆盖聊天、记忆、压缩、请求日志和模型切换。
