# 檐廊 0.3 更新

同步 tsuru0805/engawa-mcp，固定上游 4b80aa4bd2637893933c6e376ac9acf11c3c6b8d，MIT。实际部署仓库 cai5232/engawa-mcp 保留原 Dockerfile、端口与域名。

由 0.2 升至 0.3；上游提供阅读历史去重/提示、每日内容分配和网络抓取改进。注册表实际 15 个工具（README 标题存在旧数量文案，以离线 --check 与真实 tools/list 为准）。后端通过稳定白名单开放 11 个阅读工具及 shelf_add/shelf_remove/hobby_add/hobby_remove，不开放未知工具。工具定义增加或更新可能重建相应缓存前缀，不主动重建聊天 Session。

现有服务 https://engawa-mcp.yanvn.top/mcp，Coolify application z4qwaz624a7vmyggnzz1hkgx。升级前旧服务没有数据卷，已备份 `/root/.cache/engawa-mcp`，为该路径配置 `/opt/lumi-engawa-data` 的持久绑定。缓存含书架、爱好等，不能当普通临时编译产物删除。现有开关、地点/时区、服务 URL 和其他 MCP 配置不变。不要重建另一个空白实例取代旧数据。

在旧部署镜像的隔离容器中加载完整 0.3 源码：218 个上游测试通过，1 个可选浏览器测试跳过；离线 --check 确认 15 个工具。未通过测试修改生产书架或爱好。
