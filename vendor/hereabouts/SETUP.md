# 部署与账号接入

运行环境：Linux / systemd、Python 3.12。下面说的是全新安装；已经在跑的部署不要重跑初始化、覆盖配置或清空会话。

## 1. 安装采集器

以 root 执行。

- 建专用系统用户 `hereabouts`，home 为 `/var/lib/hereabouts`。
- 建代码目录 `/opt/hereabouts`、配置目录 `/etc/hereabouts`、状态目录 `/var/lib/hereabouts`。
- 把 `collector.py`、`setup-login.py` 放进代码目录，由 root 管理；`python3 -m venv /opt/hereabouts/.venv`，用 `requirements.txt` 装依赖。
- `config.example.json` 复制为 `/etc/hereabouts/config.json`：root 所有、组 `hereabouts`、权限 `0640`；配置目录 `0750`。
- `credentials.example.env` 复制为 `/etc/hereabouts/credentials.env`：root 所有、`0600`。这是 systemd 的 EnvironmentFile，不能在 shell 里 source；初次登录工具会写入真正的值。
- 状态目录归 `hereabouts` 用户，`0750`；其下 `cookies/` 归同一用户，`0700`。
- 在配置目录建一个空文件 `.config.lock`，给改配置的程序共用文件锁。
- `systemd/hereabouts.service` 装到 `/etc/systemd/system/`，`systemctl daemon-reload`。配置里 `enabled` 保持 false，先不要启动。

## 2. 初次登录

`setup-login.py` 要求 root、交互终端、`enabled=false` 且还没设 `device_id`。

```bash
python3 /opt/hereabouts/setup-login.py
```

在终端输入 Apple 账号、高德 Web 服务 Key、密码，处理 Apple 的验证码。密码不保存；可信会话存在 `cookies/`。Apple 或网络拒绝后工具会停下，不连续重试。

如果密码和验证码已经成功过，只是之后的会话登录或设备列表失败，可以在还没配置设备时续接一次：

```bash
python3 /opt/hereabouts/setup-login.py --resume
```

这个模式只用已有的 session_token / trust_token，不会退回密码或触发验证码；先拿设备列表，再选完整的设备 ID，最后问高德 Key。

设备 ID 要完整复制，包括末尾的 `=`。配置好之后采集仍然是关着的，`source_crs` 留空，开启前先校准。

### 中国区分片域名

中国区账号的 Find My 分片域名 `p\d+-fmipweb.icloud.com.cn` 有时解析不到。把配置里的 `icloud_edge` 设为 `global`，采集器只在本进程内把严格白名单 `(setup|p\d{1,3}-fmipweb)\.icloud\.com\.cn` 的 DNS 目标改为 `setup.icloud.com`，请求 URL、Host、SNI 和 TLS 校验都不变。不要简单去掉每个分片域名的 `.cn`。这条路在作者的部署上成功，不保证所有网络和账号都适用。

## 3. 坐标系校准

拿一次真实采样，和一个明确的地标核对，确认 Find My 给的是 WGS-84 还是 GCJ-02；不能凭"都是经纬度"直接选。

```bash
python3 /opt/hereabouts/collector.py --probe
```

`--probe` 会真的向 Apple 请求一次，不是日常健康检查。凭据由 systemd 的 EnvironmentFile 提供；手动 probe 要用专用用户和正确的 HOME 跑，不要在 shell 里 source 凭据文件，也不要把 token 贴到命令行。

确认后把 `source_crs` 设为 `wgs84` 或 `gcj02`。WGS-84 会经高德转换再逆地理；写进快照的始终是原始点加坐标系标注。高德参数顺序是经度、纬度。

## 4. 开启与日常

- 开启：把 `config.json` 的 `enabled` 设为 true，`generation` 加一，`enabled_since` 写当前时间，然后 `systemctl start hereabouts`。
- 关闭：先把 `enabled` 设为 false 并换 `generation`，再 `systemctl stop hereabouts`。读 `latest.json` 的程序应核对 `generation` 和 `device_id`，拒绝过代数据。
- `status=needs_login` 时先保留配置和 cookies，再诊断；采集器不会自己输密码。重新登录：

```bash
python3 /opt/hereabouts/setup-login.py --relogin
```

  只在采集器停着时可用，沿用账号、设备、Key、坐标系和地点，不保存密码，失败即停。

- 常用地点写在 `/etc/hereabouts/places.json`（root `0600`），由你的客户端维护；名为 `家` / `宿舍` / `home` 的那一个被当作家，用于"回家路上"的判断，可用 `config.json` 的 `home_place_names` 改。
- 在路上的手动开关：客户端往 `config.json` 写 `travel_switch: {"state": "on" | "arrived", "at": <时间戳>}`，同一个 `at` 只被消费一次。
- 启动时网络失败也会正常退出，避免自动认证循环；先确认连通性，再决定恢复采集。

日常看 systemd 的 ActiveState / NRestarts，和 `latest.json` 的 `status`、`sampled_at` 年龄、`accuracy_m`、有没有地址。诊断时不要读或打印完整凭据、cookies、原始认证响应。

## 5. 测试

```bash
cd /opt/hereabouts    # 或仓库目录
python3 -m unittest discover -s tests -p 'test_*.py' -v
python3 setup-login.py --self-check
```

测试全部离线。真实的 Apple 登录、位置请求和模型消息要另外安排。
