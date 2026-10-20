# Makers 部署与存储适配

本文件替代此前要求PostgreSQL或服务器SQLite的部署步骤。2026-10-20：本地适配已完成，用户已授权审查并推送代码；尚未使用真实Makers或坚果云凭证做读写验证。

## 本次上线配置

官网正式地址为 https://www.ghowlchoir.top，工作区为 https://workspace.ghowlchoir.top。官网项目设置 PUBLIC_SITE_URL=https://www.ghowlchoir.top、PUBLIC_WORKSPACE_URL=https://workspace.ghowlchoir.top；工作区设置 PUBLIC_SITE_URL=https://www.ghowlchoir.top、BETTER_AUTH_URL=https://workspace.ghowlchoir.top。

当前控制台截图中三个域名仍绑定同一个官网项目。需先创建工作区项目，再将 workspace 域名迁入，并按新项目给出的值核对DNS和HTTPS。官网保留根域名及www。域名分离后才在官网 edgeone.json 合并 redirects 的非www到www规则（source为$host，destination为$wwwhost，statusCode为301）；当前不预置此规则，避免把尚未迁出的workspace域名一起重定向。

现有官网若仍以仓库根目录作为静态发布目录，推送代码不会自动完成应用迁移。必须将官网项目根目录改为 apps/public-site、输出目录改为 dist，并核对构建日志；不能公开发布整个仓库。旧根目录 index.html 仅保留作参考。

## 部署结构

同一GitHub仓库对应两个Makers项目：

| 项目 | 根目录 | 框架 | 构建 | 输出 |
| --- | --- | --- | --- | --- |
| 公开官网 | apps/public-site | Astro | npm run build | dist |
| 团内工作区 | apps/workspace | Next.js | npm run build | .next |

两个项目都必须以仓库根目录的锁文件安装npm工作区依赖，安装阶段在仓库根目录执行 `npm ci`，并运行根目录postinstall以准备PDF.js静态资源。若控制台安装命令以子项目目录为起点，设为 `cd ../.. && npm ci`。选择子项目根目录的实际安装起点需要根据首次构建日志核对；不要只上传子目录而遗漏根锁文件、scripts和packages目录。

不要将整个仓库作为静态资源发布。工作区必须使用Next.js完整后端适配，不能导出为纯静态网页。工作区建议独立子域名；域名需用户确认后配置，当前不自动更改DNS或部署。

官网设置 `PUBLIC_WORKSPACE_URL` 指向工作区的HTTPS地址；工作区 `PUBLIC_SITE_URL` 指向公开官网。项目中的edgeone.json已准备私有响应不缓存及函数最长120秒配置。首次部署后必须验证响应头生效、缓存未命中、Node运行时兼容官方Blob SDK和Next.js 16。

## 生产环境变量（工作区项目）

| 变量 | 值 |
| --- | --- |
| CHOIR_STORAGE | makers |
| MAKERS_STORE_NAME | choir-private-v1（同一项目内的独立命名空间） |
| BETTER_AUTH_SECRET | 至少32字符随机密钥；此名字为兼容旧配置保留，现在用于Blob记录加密 |
| BETTER_AUTH_URL | 工作区完整HTTPS源地址，不带末尾斜线，用于同源校验 |
| PUBLIC_SITE_URL | 公开官网HTTPS地址 |
| LOCAL_REVIEW | false |
| JIANGUOYUN_USER | 坚果云邮箱 |
| JIANGUOYUN_APP_PASSWORD | 独立第三方应用密码 |
| JIANGUOYUN_ROOT | 已存在的专用文件夹，相对于 /dav/ |

Makers函数内使用官方SDK自动身份，不需要把API Token放入前端。若在本地脚本中管理正式账号，需要在私有 `.env.local` 额外设置 `MAKERS_PROJECT_ID` 和 `MAKERS_API_TOKEN`，`CHOIR_STORAGE=makers`，并使用与部署一致的加密密钥。不要向聊天或Git提交这些值。

加密密钥必须单独安全备份。不能随意更换；否则现有索引、账号和会话无法解密。密钥轮换需要先使用旧密钥解密再重新加密，不可直接替换环境变量。

## 独立索引与权限

Blob保存的是加密JSON记录，而不是SQL数据库。文件原件仍在坚果云，浏览器不会收到网盘凭证或实际存储路径。

- resources：每份资料的独立元数据，随机ID，创建后不原地覆盖。
- ready / failures：上传完成或失败标记。未完成上传保持不可读。
- withdrawals：只追加的撤下标记，优先级高于ready；并发或迟到的发布不能让已撤下文件恢复可见。
- officers / emails：团干账号与邮箱定位。密码通过成熟库的scrypt哈希保存，验证器种子与其他记录一同AES-256-GCM加密。
- sessions / revoked-sessions / revoked-officers：独立会话及撤销标记，每次访问强一致性读取，禁用账号立即影响后续请求。
- audit：每次操作独立追加记录，避免共享数组的并发覆盖。

所有读取及目录查询显式使用Blob strong模式。SDK的onlyIfNew不提供可靠条件写入，本实现不将其作为锁，也不依赖跨对象事务。账号开通仅由可信管理员单进程执行，不支持并行创建同一个邮箱；资料ID由服务端随机生成。

登录使用“密码+六位验证器代码”一次提交。会话固定30分钟有效，不做并发续期。TOTP有标准的短时间校验窗口，不宣称同一时间窗口内验证码绝对只能用一次；没有基于非原子对象存储实现的恢复码。验证器遗失时撤销旧账号并由管理员重新开通新邮箱账号（当前不提供同邮箱复用、在线重置密码）。

登录尝试按账号和5分钟窗口独立记录，超过10次拒绝。该限制不是跨实例原子计数，极端并发边界可能超过阈值；上线前需在Makers安全规则中对登录接口补充限频。其他操作仍有进程内辅助限流，不能将其当成分布式配额控制。

## 文件大小

云函数请求/响应体官方上限6MB。本版网站上传、下载、PDF预览统一限制4MiB，给multipart和运行平台编码留出余量；PDF最多200页。没有偷偷把凭证交给浏览器，也不使用公开分享链接绕过鉴权。

超过4MiB暂不支持通过网站传输，应先压缩PDF或通过坚果云客户端管理。后续分块传输必须单独适配与验证，当前未实现。数据库索引已登记的大文件同样会被后端拒绝传输。

## 本地运行与账号开通

`CHOIR_STORAGE=local` 使用工作区 `.local/makers-data` 内的加密文件来模拟持久存储，重启后保留；生产环境代码明确禁止local模式。它不能证明云端SDK已经连通。`LOCAL_REVIEW=true` 下的示例登录仍只访问虚构资料，永远不连接坚果云。

在 `apps/workspace` 目录，本地私有环境中设置 `OFFICER_NAME`、`OFFICER_INITIAL_PASSWORD`（至少12字符）和可选 `OFFICER_IS_ADMIN=true`：

```text
node scripts/officer.mjs create 团干邮箱 operations 2027-09-01T00:00:00+08:00
```

部门可选 operations/media/training。开通后，验证器URI写入 `.local/enrollment/<账号ID>.json`，不在终端显示密钥。可信管理员通过私密渠道交付给本人，导入验证器后安全保管或清理交付副本；本文件同样不能上传Git。

停用账号：`node scripts/officer.mjs revoke 团干邮箱`。撤销标记不删除、不重新激活。旧会话不能因为另一个函数实例仍运行而恢复有效。

现有网盘文件可用 `scripts/register-resource.mjs` 导入，必须提供真实且有效的管理员会话 `CHOIR_ADMIN_SESSION`，不是任意填写管理员ID。网页管理页用于直接上传、查看独立索引和撤下。

## 仍需真实验证

1. 创建/确认独立工作区Makers项目及域名，配置环境变量。
2. 用本地脚本连接该项目Blob，开通一个真实管理员；不要把本地测试账号复制成正式账号。
3. 验证云端登录、验证码、退出及跨实例撤销；检查Cookie和私有响应不缓存。
4. 通过“检查坚果云连接”探测专用目录，再上传一个不涉密的小PDF。
5. 核对Blob索引、坚果云原件、站内PDF翻页、下载、曲谱预览拒绝及撤下后的旧链接拒绝。
6. 检查临界大小文件、上游超时、异常记录和实际流量扣量。

账号、索引、审计与会话不是自动备份。应备份Blob记录及加密密钥；只备份坚果云不足以恢复权限。追加记录会持续增长；需根据使用情况安排保留/清理方案，尤其是会话、登录尝试和审计记录。本版不自动删除审计或撤销标记。

官方参考：
- https://pages.edgeone.ai/document/blob-storage
- https://pages.edgeone.ai/document/cloud-functions
- https://pages.edgeone.ai/document/framework-nextjs
- https://pages.edgeone.ai/document/edgeone-json
- https://help.jianguoyun.com/?p=2064
