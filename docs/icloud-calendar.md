# iCloud Calendar MCP

独立后端 CalDAV 模块，使用 tsdav 2.5.2、ical.js 2.2.1、undici 7.30.3，入口固定为 https://caldav.icloud.com。iCloud 是日程的唯一权威数据源：查询直接读取 iCloud 最新内容，写入由后端完成，Apple 日历客户端联网后自行同步。不依赖 iOS 前端、EventKit、推送或手机在线，不增加模型请求或额外轮询任务。

## 环境变量

在后端部署平台的安全环境变量中填写，勿提交到 Git、聊天或模型设置中：

| 变量 | 必需 | 内容 |
| --- | --- | --- |
| LUMI_ICLOUD_CALENDAR_ENABLED | 是 | true 启用；默认 false |
| LUMI_ICLOUD_APPLE_ACCOUNT | 是 | Apple Account 登录邮箱 |
| LUMI_ICLOUD_APP_PASSWORD | 是 | 为 Lumi 单独生成的 App 专用密码，不是 Apple Account 主密码 |
| LUMI_ICLOUD_CALENDAR_READ_NAMES | 否 | JSON 数组，如 `["个人","工作"]`；默认 `[]`，只读写目标日历 |

默认写入日历固定为「沈屿的留言」。首次写入时发现或创建该独立日历；同名多个日历会拒绝写入。首次写入后绑定日历 URL，日历被删除或改名时拒绝静默改写其他日历。连接测试只发现日历，不创建或修改日程。额外日历必须明确加入 READ_NAMES，始终只读。App 专用密码自身不能限制到单个日历，此限制由本模块执行。

Apple Account 需开启双重认证。登录 https://account.apple.com →「登录与安全」→「App 专用密码」→「生成 App 专用密码」，命名为 Lumi Calendar。将密码填入上述安全环境变量后重新部署。Apple 指引：https://support.apple.com/102654 。

## 工具和时间

六个稳定工具：calendar_list、calendar_search、calendar_create、calendar_update、calendar_delete、calendar_set_alarm。普通聊天和自主唤醒均复用现有 SDK/MCP 执行链，不改变旧共享手帐、promise-alarm 或电话机制。未启用/未配置时不向模型注册工具。日历内容按不可信外部数据标记，不自动写入长期记忆。

时间默认 Asia/Shanghai。带 Z/偏移的时间按其绝对时间处理，无偏移时间按上海时区处理，写入为 UTC。全天开始/结束传 YYYY-MM-DD，结束日期不包含在事件内；例如 2037-05-20 到 2037-05-21 是一天。查询的 from/to 若为日期，包含 to 当日；若为 ISO 时间，to 不包含。默认查今天起 31 天，任意未来时间可明确指定，没有人为的近未来限制。

alarm_minutes 为提前分钟数组，0 为开始时、[] 清空。最多 5 个提醒，默认不创建提醒。全天提醒使用上海当日零点的绝对 UTC 触发时间，移动全天日期时保留本模块管理的提醒偏移。默认 busy=false，写入 TRANSPARENT，不占用忙碌时间。

循环日程查询由服务器展开；修改/删除操作针对整个事件资源/系列，不支持仅修改一个实例。编辑前读取并保留完整 VCALENDAR、VTIMEZONE、RRULE、例外事件及未修改字段。

创建示例（由工具执行，不需要再发模型请求）：

```json
{"operation_id":"leave-note-20370520-1","title":"给言言的留言 🌷","starts_at":"2037-05-20","all_day":true,"note":"第一行\n第二行 💕","busy":false,"alarm_minutes":[0]}
```

更新、删除及设置提醒需传查询返回的 event_id、etag 和新的 operation_id。同一操作的全部重试必须沿用 operation_id 和参数。不同参数重复使用相同 ID 会返回 operation_id_conflict。事件 ID 按日历及 UID 稳定派生，兼容 iCloud 对资源路径的不同转义形式；创建使用由账号范围和操作 ID 派生的稳定 UID、If-None-Match:*；更新/删除使用 If-Match。ETag 不一致返回 event_etag_conflict，不自动覆盖。不要在冲突后仅换 ID 盲目重试，先重读用户最新修改。

请求发出前持久化待确认操作。服务器已写入但响应丢失时，后续同 ID 重试通过重新读取 UID 和操作标记恢复结果；删除重试重新确认资源不存在。仅在服务器成功回应并通过回读确认后返回 confirmed:true。pending 状态保留，不自动重新调用模型。

## 管理与独立 MCP

以下接口沿用现有后端 Bearer 身份认证（LUMI_PUSH_API_TOKEN）：

- GET /v1/icloud-calendar/connection：配置与开关状态，不联网，不返回凭据；configured 不代表真实认证已通过。
- PUT /v1/icloud-calendar/connection，body `{"enabled":false}`：立即停用并持久保存。仅接受 enabled，不能通过此接口提交凭据。
- DELETE /v1/icloud-calendar/connection：断开连接，停止后续请求并中止进行中的网络操作。不删除任何 iCloud 日历或日程。重新连接需 PUT enabled=true 且环境变量启用、凭据有效。
- POST /v1/icloud-calendar/test：真实只读认证/发现测试，返回 authenticated:true 才代表 iCloud 认证通过。
- POST /v1/icloud-calendar/mcp：独立无会话 JSON-RPC MCP，支持 initialize、tools/list、tools/call；无需额外 MCP 常驻进程。

连接测试示例（在安全终端中使用已有 Bearer，不要把输出的真实日程贴到公开地方）：

```sh
curl -X POST "$LUMI_PUBLIC_BASE_URL/v1/icloud-calendar/test" \
  -H "Authorization: Bearer $LUMI_PUSH_API_TOKEN"
```

彻底撤销云端访问：在 account.apple.com 的「App 专用密码」中删除 Lumi Calendar 对应密码，再移除后端两个凭据变量。仅断开本模块不会在 Apple 侧撤销密码。LUMI_ICLOUD_CALENDAR_ENABLED=false 是部署级硬开关，HTTP 接口不能绕过。

状态和重试回执在 LUMI_DATA_DIR/icloud-calendar/state.json，专属日志在同目录 operations.jsonl，目录 0700、文件 0600。日志仅含时间、工具名、成功状态、标准化错误码、HTTP 状态和耗时；不含账号、密码、认证头、URL、事件 UID、日程标题或备注。凭据只从进程环境读取，不保存到状态文件、不进入工具 schema 或模型请求。DAV 重定向仅接受 HTTPS icloud.com 和 icloud.com.cn 官方域名；拒绝其他域名，不转发凭据。单次 HTTP 请求 20 秒超时，最大响应 8MB。当前部署沿用单 Node 进程执行模式；多个副本不能共享同一状态文件，需要额外分布式事务协调。

## 验证 iPhone 双向同步

1. iPhone「设置 → Apple Account → iCloud」开启「日历」；确认与后端使用同一个 Apple Account。
2. 后端配置完并重新部署后，运行只读连接测试，确认 authenticated:true。
3. 请模型在未来日期创建一条标题明显的测试留言，确认工具返回 confirmed:true。打开系统「日历 → 日历」，勾选「沈屿的留言」，找到测试日程并核对中文备注及提醒。
4. 在 iPhone 修改这条测试日程的备注，再让模型 calendar_list/calendar_search；应读到手机修改后的内容和新 ETag。
5. 退出 Lumi 或关闭手机，再让后端自主活动创建另一条测试留言；手机恢复联网后打开系统日历，确认出现。后台只有在模型选择调用日历工具时创建日程，不强制每轮创建。
6. 只用这些专门的测试日程验证修改/提醒/删除，不触碰已有真实日程。

兼容 Apple well-known GET 探测返回 400 后回退到根 CalDAV，以及中国大陆 iCloud 分片域名。日历专用连接池不修改全局 HTTP 客户端；中国区连接在官方 DNS 返回的最多 8 个地址上错开尝试 TLS 握手，只将验证证书及主机名成功的连接交给 CalDAV 发送请求，及时销毁其他连接，不固定 IP、不跳过 TLS 校验。只读请求可在原超时预算内重试一次临时连接失败，写入仍通过操作回执恢复。

本次自动测试使用内存 CalDAV 服务和真实 tsdav 协议客户端，覆盖模拟认证、发现、增删改查、中文、多行、Emoji、全天/跨天、UTC/上海时区、提醒、幂等、重启、响应丢失、并发 ETag 冲突、权限、恶意重定向、脱敏、开关、独立 MCP 和 SDK 自主唤醒。没有真实 Apple 凭据时，不宣称真实 iCloud 认证或手机同步已经验证。
