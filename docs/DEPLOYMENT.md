# 部署与运维

## 本地

按根目录 README 安装。`scripts/start-local.ps1` 启动或复用端口 8000、3001，并启动 worker；日志在 `.runtime`。`stop-local.ps1` 仅停止脚本记录且命令匹配的进程。旧原型 4173、4186 不受影响。

本地账户的随机密码保存在 `LOCAL-ACCESS.md`。生产不创建本地站长与审核员账号。

## Docker / PostgreSQL

需要 Docker Compose v2；PostgreSQL 只运行在服务器，本地继续使用 SQLite。已有数据迁移时必须沿用原 ENCRYPTION_KEY，不能为已有密文重新生成加密密钥：

```powershell
cd api
.venv/Scripts/python -m app.database_transfer export ../.runtime/business.jsonl.gz
cd ..
api/.venv/Scripts/python scripts/configure-production.py --source-env api/.env --output .runtime/production.env
api/.venv/Scripts/python scripts/package-release.py .runtime/release.tgz
```

分别上传代码、私有配置和迁移包到服务器发布目录、`/opt/kugni/shared/production.env`、`/opt/kugni/shared/storage/import/business.jsonl.gz`。上传 `storage/uploads` 和 GeoIP 文件，不上传本地 SQLite。导入只针对首次空库，在事务内校验完整性；已导入文件按摘要幂等重试，拒绝覆盖非空业务库。

```bash
cd /opt/kugni/releases/<release>
bash scripts/server-build.sh
docker compose --env-file /opt/kugni/shared/production.env config --quiet
docker compose --env-file /opt/kugni/shared/production.env up -d --no-build
```

`KUGNI_RELEASE` 应与发布目录名称一致。共享小内存服务器使用上述串行构建脚本，前端构建限制为 1 CPU、768 MB 内存和最多 1.5 GB 内存加交换空间。常规环境也可使用标准 Dockerfile，通过 `docker compose --env-file production.env up -d --build` 构建。

服务包括 PostgreSQL 17、迁移任务、FastAPI、Next.js 与 worker。迁移成功后 API 才启动。API 和数据库不直接发布宿主端口；Web 绑定 `127.0.0.1:3001`。`docs/nginx.conf` 为 HTTPS 反向代理示例，需填写可用证书路径并在服务器安装 Nginx。

正式域名固定为 `https://www.kugni.com`，Cookie 只通过 HTTPS 发送。生产配置禁止内网检测。内部 Next 回调使用共享密钥，不应把此密钥提供给浏览器。

初始化完成后，生产密码在 `production.env` 的 `BOOTSTRAP_PASSWORD`，立即登录修改。再次 seed 不覆盖已有管理员密码和运营数据。

## 当前服务器 IP 预览（2026-11-27）

前台 `http://82.158.228.144/`，管理登录 `http://82.158.228.144/admin/login/`。应用位于 `/opt/kugni/current`，私有配置在 `/opt/kugni/shared/production.env`，不在公开目录或仓库。管理员使用服务器独立随机密码，本机私有访问说明位于 `.runtime/SERVER-ACCESS.md`；迁入的本地测试账户已停用。

IP 阶段使用 `ENVIRONMENT=preview`、HTTP 来源和非 Secure 会话 Cookie。Nginx 独立的 IP 虚拟主机返回 `X-Robots-Tag: noindex, nofollow, noarchive`，robots 全站禁止抓取；规范地址与站点地图仍使用 `https://www.kugni.com`。这不等于完成正式 HTTPS 上线。域名解析就绪后安装证书，切换 `ENVIRONMENT=production`、`COOKIE_SECURE=true` 和 HTTPS 来源，再启用域名 vhost；正式域名不使用预览的禁止收录设置。

预览邮件的密码重置与通知链接使用 `BROWSER_ORIGIN`，不受尚未解析的正式域名影响；正式环境使用 `SITE_URL`。这与 canonical、站点地图的正式地址配置相互独立。

服务器实际通过 PostgreSQL 17 迁移、资料导入、加密凭证、管理登录、匿名访问拦截、内网目标拦截，以及真实 worker 检测与内部报告验证。API 和数据库仅 Docker 内网访问，Web 仅绑定宿主回环地址；其他站点保持运行。

## 检测、邮件与权益

- 后台「探测账户」配置 New API / One API 账号密码或管理访问令牌，可手动/定时同步 Key、模型与余额，也可直接维护专用 API Key。计划可选择多 Key/协议/模型组合；真实调用需要有效额度。
- 注册强制邮箱验证码；已有用户可在个人设置验证邮箱。SMTP 未配置时注册发码和找回密码会明确失败。配置 SMTP_HOST、SMTP_PORT、SMTP_USER、SMTP_PASSWORD、SMTP_FROM，验证码支持 587 STARTTLS 和 465 TLS。不得把验证码写进日志。
- 在线支付尚未接网关，使用管理员核对付款；需要接网关时增加签名回调和幂等支付事件，不能开放普通编辑修改付款状态。
- 告警当前写站内消息，不发送 Webhook 或邮件。
- 探测账户支持标准 `/api/user/checkin` 每日签到，不绕过验证码或二次验证；非标准系统需另写适配器。低余额写入「站内通知」，同步失败可在「账户同步记录」查看。
- 积分权益可选人工发放或自动发码。「兑换码库存」每行导入一份真实权益，加密储存，兑换成功自动发给用户；未发出的库存可删，已有发放记录的批次禁止删除。自动发码不等于接入第三方自动开户、充值或支付。
- 指纹基线库绑定可信源 Key、协议、准确模型 ID 和来源，6–30 轮实际采样；至少两种模型独立校准通过后启用。采集会消耗接口额度。不能把中转站自报型号当可信来源。
- 流量统计以公开页面匿名事件为准；90 秒在线窗口，页面每 30 秒刷新统计。同会话按顺序计算漏斗。地区需要 `GEOIP_DATABASE` 指向本地 City MMDB；本机已配置，Docker 需将文件放入 storage 卷并设置容器路径。GeoLite 约 50 MB，无翻译模型或付费定位接口。
- Nginx 入口覆盖 X-Forwarded-For 为真实连接 IP；API 仅允许内部网关访问。若前面还有 CDN，先配置可信 real_ip，再使用该地址，禁止直接相信用户传来的 XFF。

## 备份与恢复

公告、渠道和模型报价采集要求见 [STATION-SOURCES.md](STATION-SOURCES.md) 与 [DATA-OPERATIONS.md](DATA-OPERATIONS.md)。保持 worker 常驻；当前17家每日任务，其中9家启用报价同步。公开来源按任务选择直连或配置的采集代理；登录来源绑定加密保存的账号和会话。代理使用 `STATION_SOURCE_PROXY_URL`，DoH使用 `STATION_SOURCE_DNS_URL`；部署时填写实际可达出口。免费英文翻译可另设 `TRANSLATION_PROXY_URL`，留空复用采集代理。健康面板不发送通知。全站 SEO 已配置北京时间每日06:20，支持问题批量复检。

服务器已启用 17 家元数据定时任务，9 家有渠道数据、9 家同步模型报价。迁移先暂停所有调度，`python -m app.database_transfer resume-metadata` 仅恢复元数据和 SEO 调度，计算未来执行时间，不补跑旧队列、不重发积压邮件。旧付费检测计划保留暂停，可在后台核对额度和目标后启用。源登录会话继续加密复用，过期正常续期；不绕过验证码、二次验证或访问挑战。

root 可运行 `bash /opt/kugni/current/scripts/server-backup.sh`。`/etc/cron.d/kugni-backup` 每日北京时间 03:40 调用同一脚本，备份数据库、上传文件、GeoIP、加密配置和发布位置，生成 SHA-256，保留近 7 天。目录和文件仅 root 可读，另保存本机副本；备份包含解密密钥，不能放入公开下载或 Git。

运行 `bash /opt/kugni/current/scripts/server-restore-drill.sh /opt/kugni/backups/kugni-<UTC时间>.tgz` 可校验摘要、在独立临时库执行 `pg_restore --exit-on-error`、检查核心表并验证文件包可读取，完成后仅移除临时库。实际切换恢复必须先暂停写入、保留原库并在新库验证，不能直接覆盖线上库。

升级先备份，再重建镜像并运行迁移。保留原镜像和备份；迁移更改需要新增 Alembic 版本，不要在现有线上版本中直接改表。
