# Dreamvault 梦匣

来自 vellwarren/Dreamvault，固定上游 f048e87569ff9a055eedd596fc702c167bc95d1d。完整原始源码、教程和 PolyForm Noncommercial 1.0.0 许可证保留在 vendor/dreamvault；用于个人非商业系统。iOS 使用上游 SwiftUI 示例适配，许可证同时随 App 打包。

`src/dreamvault.js` 接入既有业务工具桥，工具 `dreamvault` 的动作有 list/read/write/skip/reveal。主模型可在聊天和自主唤醒时选择写公开或密封日记，也可以 skip；不另建生成模型、定时器或通知，不自动存入 Nocturne。不会替换现有心绪日记。所有修改需稳定 operation_id，同一 ID 同参数返回回执，参数冲突返回 409；并发写串行、原子替换。生产从空日记开始，不导入示例假数据。

数据保存在 `/data/dreamvault/journal.json`，按聊天隔离，目录 0700 / 文件 0600；损坏数据报错，不静默覆盖。`LUMI_DREAMVAULT_ENABLED=false` 可关闭模块，数据保留。

App 聊天菜单新增「梦匣」：分页、公开/密封卡片、收藏与收藏筛选、长按修改标题/带入聊天。带入后返回聊天，不自动发送一条消息。密封正文在前端列表、标题/收藏返回值和临时队列元数据中始终为 null；密封原因不经这些 API 返回。模型自身写入时的工具参数仍属于现有受认证的模型请求日志范围，这不是加密保险箱，也不保证对拥有后端文件/完整请求日志权限者隐藏。

认证 HTTP 入口：
- GET `/v1/chats/:thread/dreamvault?page=1&limit=20&bookmarkedOnly=false`
- PUT `/:id/title`，JSON `{title}`
- POST `/:id/bookmark`，JSON `{bookmarked}`
- POST `/:id/take-to-chat`：服务端绑定路由中的聊天，不接受任意 session_id 跨线程选择。
- GET `/context`：仅队列元数据。

显式“带入聊天”复用上游临时上下文规则：45 分钟或三次成功的普通聊天轮次，以先到为准；进程重启会丢失未消费队列。失败请求不扣次数，自主唤醒和电话不消费。每次只向当前用户消息追加受外部数据标记的材料（正文最多 2200 字符），系统提示词、已有消息、模型路由及压缩设置不改。到期是停止后续注入，已进入模型/会话历史的内容不会被撤回或偷偷清除。

验证覆盖：公开/密封序列化、跨线程隔离、重启持久化、幂等/冲突、并发写、skip、收藏筛选先于分页、标题、45 分钟/3 次消费、失败保留、认证接口，以及实际聊天 HTTP → SDK 工具写入 → App 显式选择 → 后续用户消息的模拟集成。测试仅用合成数据和模拟上游。
