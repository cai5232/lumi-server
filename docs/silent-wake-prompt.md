# 可编辑静默说明

入口：设置 → 提示词管理 → 自主相关提示词 → 静默提示词。也可在原「编辑标签与工具介绍」列表找到「自主唤醒静默提示词」。

复用授权、版本冲突保护及原文恢复接口：`GET/PUT /v1/settings/tag-prompts/wake-silent`，`GET ...?original=1`。独立持久化于 `tag-prompt-wake-silent.json`。

默认原文保持为「回复 [[LUMI_SILENT_WAKE]] 可选择这次不发消息。」。只编辑说明正文，包裹格式仍由后端装配。`[[LUMI_SILENT_WAKE]]` 是应用识别的标签，编辑说明时应保留。

每次自主/情境唤醒在当前用户请求的 `wake_delivery_protocol` 加载最新保存文本。不会追加到日常聊天的 System Prompt，也不修改历史消息、人格、模型选择或会话。清空说明不会停用后端对既有标签的解析。

测试包含保存、重新读取、版本冲突、恢复原文，以及模拟 SDK 的重启后唤醒注入、日常聊天不加载、系统提示词和 Session 不变。
