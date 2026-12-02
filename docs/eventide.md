# Eventide 接入

使用 [Chuli (@chuli1122) 的 Eventide](https://github.com/chuli1122/Eventide) 0.1.0，引擎固定在 ce92a07b03c228c38894b9b06da5c2e392320d33。完整上游保存在 vendor/eventide，保留原始许可证、Required Notice 和 SPDX。上游采用 PolyForm Noncommercial 1.0.0；此部署用于用户个人使用。

src/eventide-bridge.py 只做 JSON 适配，不联网、不调用模型。Node 通过既有 SDK 业务工具桥暴露 eventide 工具，支持状态查询、互动结算、事件、明确指定周期、梦种、梦境时机和余温。互动由当前主模型按已发生的内容判断；没有额外结算模型请求，也没有另起自动梦境生成任务。上游默认设置和状态范围不变。

普通聊天及自主唤醒准备请求时按时间推进状态，将原版 ephemeral_state 卡追加在当轮动态上下文中。系统人格、Nocturne、原有 pulse/情绪系统和压缩配置保持原样。旧卡从历史重放中剔除；SDK 原有 transcript 由原有管理机制维护。工具定义首次增加可能使部分缓存重新建立，不强制换窗。

状态保存在 LUMI_DATA_DIR/eventide-state.json。写操作必须给 operation_id；相同线程内重试 ID 幂等，最多保存最近 2000 个操作回执。单进程串行、临时文件原子替换、0600 权限；损坏状态报错而不静默重置。可设置 LUMI_EVENTIDE_ENABLED=false 停用，原状态保留。需要 Python >=3.9，无额外 Python 运行依赖。

受现有 Bearer 身份认证保护的 GET /v1/eventide 可检查实时状态。状态仅作为当下线索，普通聊天界面不显示内部卡；未修改手机端界面。自动推进失败时记录不含私密内容的警告，继续原聊天。
