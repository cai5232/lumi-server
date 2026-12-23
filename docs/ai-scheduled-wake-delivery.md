# AI 自定时间的唤醒必须交付消息

只有 AI 自主调度模式下，实际到期且来源为 `ai` 的定时唤醒才强制交付。首次设置产生的计时、提前到来的场景触发、固定间隔模式继续沿用已有静默选择；用户的勿扰、睡眠和前台请求优先级保持不变。

到期请求的当前用户附加指令不加载可编辑的静默提示词，也不提供 `none` 动作，明确要求输出正常消息。系统提示词、人格、工具定义及 SDK Session 不随本规则重建或修改。

若实际正文误带静默暗号或 `action=none`，去掉暗号后正常交付正文。只有暗号、调度标签或空内容的结果记为 `generation_failed`，不会伪造问候或记作成功静默。完成的 SDK 请求仍正常 finalize，避免锁住后续模型切换。

失败后使用既有设置间隔退避，来源保留为 `ai_required_retry`，后续仍必须交付消息；不在当前 pulse 连续重试，也不额外请求其他模型。用户切换模式或正常更新调度时沿用已有行为。

验证：`silent-wake.test.js`、`harness-wake-cache-flow.test.js`、`harness-native-cache.test.js`、`manual-context-compaction.test.js`。覆盖错误静默标记、纯暗号、重启后退避、SDK finalize、后续切换模型、固定静默与同 Session 的 system/tools 字节一致性。
