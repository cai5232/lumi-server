# 消息拉黑

聊天顶栏「… → 拉黑（关闭消息通知）」及「解除拉黑」。默认关闭，不自动拉黑。

状态独立保存在后端 `/data/message-block.json`，按聊天区分。客户端只有在后端保存成功后更新开关；前台缓存状态另用于过滤已在途的前台通知。

普通 APNs 消息在统一发送入口检查状态。PushKit 来电、来电通知及后台闹钟同步不受影响。所有聊天、存储、模型线路、长期记忆和自主唤醒保持原样。解除时不重发历史通知；消息创建时间落在过去拉黑区间内的延后推送也会被过滤。

模型在下一次正常聊天或自主醒来时，在当前用户请求附加上下文中收到拉黑状态和用户原话。不会改系统提示词、工具定义、历史消息或重建 SDK 会话，也不会单独调用模型。解除状态同样通过该后缀告知。

授权接口：`GET/PUT /v1/chats/:id/message-block`；PUT 请求为 `{ "blocked": true/false }`，使用现有 Push API 认证。

测试：`node --test test/message-block.test.js test/notification-identity.test.js test/chat-text-stream.test.js`。测试使用临时目录和假的 APNs 传输，不发送真实通知。
