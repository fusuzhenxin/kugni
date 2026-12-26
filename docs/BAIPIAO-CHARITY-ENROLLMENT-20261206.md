# 白嫖目录运营站点补充 · 2026-12-06

来源：https://baipiao.org/charity/

目录本次包含 89 条记录，`data-status` 为 active 的 67 条，expired 的 22 条。部分已失效卡片仍保留“运营中”的旧标签，因此采集程序不单独相信可见标签。按用户“少量、有社区关注”的原要求，以目录关注提示作发现优先级，去除已收录域名及 API 域名别名，再核对官网配置、公告和模型目录。目录关注提示不是本站投票、流量、可用率或排名依据。

本批新增 8 家：

| 站点 | 当前官网 | 核实情况 |
| --- | --- | --- |
| 星见雅 API | https://new.xinjianya.top | 官网明确公益定位、启用签到；34 个精确型号、13 条公告、5 个来源监测项。 |
| 幻城网安 API（原 iamhc） | https://api.hcnsec.cn | 旧域名 `api.iamhc.cn` 首页明确迁移。新官网配置和 28 条公告可读；当前提供国产模型免费权益与付费订阅。报价接口需登录，型号总数留空。部署服务器目前直连失败，不启用定时任务。 |
| 维云 VSLLM | https://vsllm.cc | 84 个型号、19 条公告；当前签到发放套餐权益。付费与免费权限分别说明，API 地址按近期公告使用 `https://api.vsllm.cc/v1`。 |
| Rua Chat | https://api.rua.chat | 209 个型号、58 条公告；当前自助注册关闭，福利可能要求群内绑定。仍有现有账号服务和近期公告，不把“运营中”写成“开放注册”。部署服务器读取接口连续超时，保留本地公开快照，自动任务暂时停用。 |
| S3AI API | https://ai.furry.vg | 157 个型号、19 条公告、5 个来源监测项；有 free 分组，但当前签到关闭。社区绑定、GitHub 账号时长、地区和来源限制分别说明。来源中少数公告日期为 2126 年，保留源日期，不伪造成当前公告；前台沿用现有日期筛选。 |
| Liminality API | https://beizhi.dedyn.io | 57 个型号、5 条公告；每日签到“橘子”额度和充值并存，按有免费权益的商业服务收录。 |
| Cat API | https://api.catcat.top | 25 个型号、1 条公告；签到已改群内处理。旧公告称临时开放注册，但当前配置显示注册关闭，介绍采用当前限制。 |
| DeadlySignal API | https://myapi.creitingameplays.com | 182 个型号、3 条公告；有指定免费型号及 nvidia-free 分组。GitHub 授权启用，密码注册、每日签到关闭。 |

共 748 条按站点分别去重的精确型号记录（跨站可以重复，并非 748 种独立模型）、146 条源公告、10 个来源监测项。没有发起模型计费调用，因此本站实测分数、延迟和可用率不填模拟值。New API 来源监测缺少可靠心跳校验时保持“未核验”，不因为采集成功就填正常状态历史。

## 保存内容

- `shared/baipiao-charity-stations-20261206.json`：自行整理的中英文介绍、SEO 标题和描述、准确入口、福利/限制说明、公开来源依据与规范化快照。
- `shared/station-icons/public-stations/`：官网下载并校验、去元数据、缩至不超过 256 像素的本地 WebP 图标。幻城公告配置的图片不可读，使用其官网 favicon；未伪造独立商标。
- `scripts/crawl-baipiao-charity.py`：可重复运行的目录发现和公开元数据采集程序，输出报告供核实，避免目录一变就覆盖运营编辑。
- `scripts/enroll-public-stations.py`：按域名和稳定路径去重后导入，保留已有编辑及排期。

不沿用来源作者的推广参数；`/go.html?u=...` 解包为目标网址，`aff`、`code`、`utm_*` 等参数及 `/i/{code}`、`/r/{code}` 路径移除。未复制来源目录的赞踩、流量、延迟、可用率或实测成绩。

## 运行方式

```powershell
api/.venv/Scripts/python.exe -X utf8 scripts/crawl-baipiao-charity.py --output .runtime/baipiao-charity-review --min-attention 20 --limit 15
api/.venv/Scripts/python.exe -X utf8 scripts/enroll-public-stations.py --manifest shared/baipiao-charity-stations-20261206.json --dry-run
api/.venv/Scripts/python.exe -X utf8 scripts/enroll-public-stations.py --manifest shared/baipiao-charity-stations-20261206.json
```

采集程序对每个外部请求校验目标地址，限制响应大小，最多 4 家并发。只读取公开数据，不注册账号、不登录、不执行远程代码、不绕过访问验证。新站首次资料需要核实后才导入；动态公告和报价通过后台已有采集任务更新。

六家部署服务器已成功读取公告和报价的站点安排每日北京时间 05:30、05:40、05:50、05:55、06:00、06:05 更新。Rua Chat 采集任务暂时停用，幻城仅保存当前资料与公告快照，服务器连通后再启用或配置自动采集。模型、公告、来源状态均存数据库，沿用后台编辑删除和采集任务管理。

本批数据单独同步，导入前备份数据库和上传文件，线上应用版本保持不变，不携带本地未发布的自动排名等代码。
