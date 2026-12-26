# Edge 登录与服务器采集授权

2026-12-13：Yomi、Sidrune、哈吉米、北洛均已导入用户主动导出的 Edge 授权，经服务器真实接口核验并完成采集；公开站点详情 API 已核对。原始 HAR 留在本机，不上传服务器。

| 站点 | 模型 | 报价行 | 渠道/分组 | 型号状态行 | 已发布公告 | 每日北京时间 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Yomi | 62 | 118 | 15 | 122 | 32 | 06:04 |
| 哈吉米 | 80 | 271 | 21 | 165 | 1 | 06:18 |
| Sidrune | 94 | 346 | 26 | 0 | 9 | 06:24 |
| 北洛 | 57 | 185 | 12 | 0 | 6 | 06:26 |

型号状态行包含跨组汇总和具体型号分组，不等于独立模型数量。Yomi、哈吉米采用登录报价和登录模型性能接口；指标来自站方统计，不冒充 KUGNI 独立 Key 实测。特殊计费保留原始规则，任务的“部分成功”来自报价提示，以上最近任务无采集错误。

## 一次性准备授权文件

在每家已经登录的 Edge 页面分别操作：

1. 按 F12，打开 Network / 网络，清空网络记录，然后刷新该站页面，等待页面加载完成。
2. 开发者工具设置 → Preferences / 首选项 → Network / 网络，启用 `Allow to generate HAR with sensitive data`（允许生成包含敏感数据的 HAR）。
3. 回到 Network，使用导出按钮，选择 `Export HAR (with sensitive data)`。普通 sanitized 导出会删掉授权头，不能用于连接。
4. 分别保存到项目内 `.runtime/account-reconnect-20261213/inbox/`，文件名如下。

| 站点 | 文件名 |
| --- | --- |
| Yomi | `yomi-api.har` |
| Sidrune | `sidrune.har` |
| 哈吉米 | `hajimi.har` |
| 北洛 | `beiluo-api.har` |

只需导出当前这家的一次页面刷新，不需要重新登录。导出记录应包含 Sub2API 的 `/api/v1/auth/me` 或 New API / Yomi 的 `/api/user/self` 成功请求。New API / Yomi 也支持同源成功 `/api/user/auth/refresh` 响应；仍须由服务器真实个人资料接口核验身份。

HAR 包含登录凭证，请只留在上述本机目录，不发到聊天、代码仓库或公共网站。该目录已由 `.gitignore` 排除。采集连接成功后不再需要保留原始 HAR。

Edge 官方导出说明：https://learn.microsoft.com/en-us/microsoft-edge/devtools/network/reference#save-all-network-requests-to-a-har-file

## 运维入口

在项目根目录运行：

```powershell
api/.venv/Scripts/python.exe -X utf8 scripts/connect-station-sessions.py --inspect
api/.venv/Scripts/python.exe -X utf8 scripts/connect-station-sessions.py
api/.venv/Scripts/python.exe -X utf8 scripts/connect-station-sessions.py --apply
```

三个命令依次是：只检查服务器配置、本机检查 HAR、验证并保存会话后触发采集。使用已有 Windows DPAPI 加密的 SSH 凭证和已保存的主机指纹；不接受未知主机。

可用 `--input-dir` 指定用户导出目录，`--station hajimi` 只处理一家。默认拒绝身份变化；本次哈吉米浏览器实际账号与旧配置不同，使用 `--allow-identity-update` 明确绑定导出账号，要求 HAR 用户 ID 与真实接口完全相符，并删除旧账号密码、启用仅会话模式。旧加密凭证及任务配置保留私有审计备份。仅会话模式无法续期时明确要求重新授权，不尝试其他账号密码。

原始 HAR 不上传。仅提取指定站点账号请求的 Bearer、会话标识和必要登录 Cookie，经 SSH 标准输入发送。服务端只访问已配置的同源个人资料接口，验证身份与保存的账号一致后，才加密写入 Credential。验证失败不进行密码重试、不替换原会话。

导入前将旧账号记录及已经加密的凭证备份到服务器私有审计目录。导入成功会为绑定该账号的启用任务入队；入队并不等于采集成功，需要继续检查站点采集记录及各数据集的数量、错误和更新时间。

## 续期限制

有些 HAR 只有访问令牌，没有续期令牌。普通刷新并不保证发生令牌续期。工具只在同源成功的续期响应与已验证请求的访问令牌一致时提取 Sub2API 续期令牌，不读取浏览器的隐藏存储。

因此不能承诺一次导入永久有效。已有采集器会复用会话，并按站方支持的方式续期；无法续期且站方仍要求验证码时，需要重新授权。若站方绑定浏览器环境或出口 IP，服务器验证可能直接失败，工具会明确保留原凭证。

本次 Yomi、哈吉米已保存站方轮换的 `new_api_refresh` Cookie，保留路径与有效期，只用于配置的来源；响应新 Cookie 优先于导出请求里的旧值。两家都已实测过期访问令牌自动续期成功。Sidrune、北洛仅导出了访问令牌，未取得续期凭证：当前访问令牌分别于北京时间 **2026-12-14 00:37:57**、**2026-12-14 00:36:41** 到期。到期后若密码登录仍受验证码限制，需要重新授权，不能称为永久接通。

当前仅提供运维导入入口，没有新增公开的会话导入 API，也没有改动前台页面。
