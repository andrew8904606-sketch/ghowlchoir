# Makers 部署与存储适配

> 2026-10-28：新上传和下载已改为 COS 直传／授权交付；Makers Blob 继续保存现有账号和索引。真实 COS 配置步骤以 [COS 接入指南](COS_SETUP.md) 为准，本地连接真实 COS 的完整网页验收已通过；Makers 部署验收继续进行。下文坚果云相关说明仅用于旧资料维护与历史记录。

本文件替代此前的两个Makers项目方案及PostgreSQL/SQLite方案。2026-10-20：整合为单个Next.js部署，官网源文件仍用Astro生成静态页面；尚未使用真实Makers或坚果云凭证做读写验证。

2026-10-27：现有工作区结构保留，基础文件功能已改为独立上传、文件名／人工关键词搜索、气泡编辑与原件下载；不预览，不运行Agent。当前实现及本地验证见[实施记录](FILE_LIBRARY_IMPLEMENTATION.md)，本轮尚未部署。本文历史上线配置不得视为本轮云端联调结论。

## 本次上线配置

官网正式地址为 https://www.ghowlchoir.top，工作区为 https://workspace.ghowlchoir.top。三个域名（含ghowlchoir.top）都保留在现有ghowlchoir项目中，不需要另建项目或迁移DNS。

应用middleware.ts根据Host精确分流：workspace.ghowlchoir.top进入团内工作区；www与平台预览域名显示官网；ghowlchoir.top以308跳到www，保留路径和查询参数。不要在edgeone.json添加对所有域名生效的$host到$wwwhost规则，否则会误伤workspace。转发的Host不是认证凭证，文件接口仍检查每次会话和团干权限。

构建固定使用next build --webpack，并保留Edge runtime的middleware.ts入口。已观察到Makers在加载Turbopack/Node Proxy产物时出现“module factory is not available”，故暂不使用Next.js 16默认的Turbopack及proxy.ts。Next提示middleware命名弃用是已知兼容取舍，不要自动迁移。构建结束会检查middleware-manifest的Webpack Edge运行时及入口文件，日志应显示“Makers Edge middleware verified”。本地生产测试不替代Makers真实部署验证。

现有Makers项目根目录改为apps/workspace，框架Next.js，构建命令npm run build，输出.next。不要再选apps/public-site或dist，也不能将整个仓库公开为静态目录。旧根目录index.html仅保留作参考。

## 部署结构

同一GitHub仓库现在只对应一个Makers项目：

| 项目 | 根目录 | 框架 | 构建 | 输出 |
| --- | --- | --- | --- | --- |
| 官网和团内工作区 | apps/workspace | Next.js | npm run build | .next |

必须以仓库根目录的锁文件安装全部npm工作区依赖。若控制台安装命令以apps/workspace为起点，设为 `cd ../.. && npm ci`；若平台自动在仓库根目录安装，则用 `npm ci`。首次根据日志核对起点。不要只上传子目录，也不要省略构建所需开发依赖。

统一构建依次准备PDF.js、构建Astro官网、将公开HTML存入服务端.generated清单并复制其静态资源、构建Next.js。官网HTML由Proxy直接返回，不套用工作区布局；只有公开构建输出会复制到public，网盘资料和环境文件不会复制。构建日志须出现“Unified site prepared: 19 public pages”和“Proxy (Middleware)”。

Next构建完成后会运行expose-dependencies.mjs，将仓库根目录安装的依赖链接到应用node_modules，适配Makers插件对应用本地依赖目录的扫描。跳过反向指向apps的工作区链接并保留已有嵌套依赖，不复制密钥或源码到公开目录。日志应出现“Makers adapter dependencies ready”。这修复已观察到的scandir ENOENT；平台后续打包仍须以真实部署日志验证。超时字段已按平台提示使用cloudFunctions.maxDuration。

首次部署后必须验证Makers适配后的Proxy仍然按Host分流、官网可播放B站、工作区响应no-store和noindex、所有私有接口鉴权有效。当前为避免跨域缓存混淆，两种HTML均no-store，官网每次访问也会经过应用入口；这比纯静态托管增加函数请求量。不要在平台设置覆盖成“缓存全部”。官网允许B站iframe，工作区只允许同源下载接收页，并禁止被其他页面嵌入；下载错误页单独使用同源嵌入与nonce脚本策略，不嵌入原件预览。

## 生产环境变量（唯一的ghowlchoir项目）

| 变量 | 值 |
| --- | --- |
| CHOIR_STORAGE | makers |
| MAKERS_STORE_NAME | ghowlchoir（当前正式账号所在命名空间，必须与本地管理配置相同） |
| BETTER_AUTH_SECRET | 至少32字符随机密钥；此名字为兼容旧配置保留，现在用于Blob记录加密 |
| BETTER_AUTH_URL | 工作区完整HTTPS源地址，不带末尾斜线，用于同源校验 |
| PUBLIC_SITE_URL | 公开官网HTTPS地址 |
| PUBLIC_WORKSPACE_URL | https://workspace.ghowlchoir.top |
| LOCAL_REVIEW | false |
| COS_BUCKET | 专用私有桶的完整名称，含APPID后缀 |
| COS_REGION | 该桶的地域，如ap-guangzhou |
| COS_SECRET_ID | 受限服务端子用户的SecretId |
| COS_SECRET_KEY | 对应SecretKey，仅服务端保存 |
| COS_UPLOAD_TTL_SECONDS | 1800，真实大小和弱网实测后调整 |
| COS_DOWNLOAD_TTL_SECONDS | 1800，真实大小和弱网实测后调整 |

原有JIANGUOYUN_USER、JIANGUOYUN_APP_PASSWORD、JIANGUOYUN_ROOT仅在仍需读取或核对旧资料时保留。不要将COS原件权限开为公开；桶版本控制必须从未开启；跨域和最小权限清单见COS接入指南。

Makers函数内使用官方SDK自动身份，不需要把API Token放入前端。若在本地脚本中管理正式账号，需要在私有 `.env.local` 额外设置 `MAKERS_PROJECT_ID` 和 `MAKERS_API_TOKEN`，`CHOIR_STORAGE=makers`，并使用与部署一致的加密密钥。不要向聊天或Git提交这些值。

加密密钥必须单独安全备份。不能随意更换；否则现有索引、账号和会话无法解密。密钥轮换需要先使用旧密钥解密再重新加密，不可直接替换环境变量。

### 登录失败时核对存储空间

本地开通正式账号与线上项目必须使用相同的MAKERS_STORE_NAME、项目ID和加密密钥。命名空间不是必须固定为示例值；如果账号建在自定义命名空间，线上也必须填写该名称。2026-10-21联调发现本地使用ghowlchoir而线上使用choir-private-v1，导致线上读取空账号库并返回LOGIN_FAILED；已将线上命名空间统一为ghowlchoir。后续不要直接覆盖成示例默认值。

COS_BUCKET 和 COS_REGION 需同时对构建环境可见：构建时将仅包含公开桶域名的工作区 CSP 固化到 Edge middleware，避免依赖云函数的运行时环境。不要把 SecretId 或 SecretKey 放进 next.config 的 env 字段。更换桶或地域后必须重新构建。

修改环境变量后必须创建新部署，现有部署不会自动切换配置。若本地云端验证成功但线上仍失败，先核对生产部署时间与配置，不要重复创建账号或更换密码。

## 独立索引与权限

Blob保存的是加密JSON记录，而不是SQL数据库。新文件原件保存到COS私有桶；浏览器收到仅针对单对象、限时有效的上传／下载地址，不收到永久SecretKey。签名地址不存入索引或普通日志。

- resources：每份资料的独立元数据，随机ID；覆盖上传切换至新的原件路径。
- keyword-edits：按资料与关键词标识独立保存人工修改和删除标记，未来自动特征不得覆盖。
- operations：上传与清理操作状态；未知结果保留待核实，不等于自动后台重试任务。
- ready / failures：上传完成或失败标记。未完成上传保持不可读。
- withdrawals：只追加的撤下标记，优先级高于ready；并发或迟到的发布不能让已撤下文件恢复可见。
- officers / emails：团干账号与邮箱定位。密码通过成熟库的scrypt哈希保存，账号记录AES-256-GCM加密。
- sessions / revoked-sessions / revoked-officers：独立会话及撤销标记，每次访问强一致性读取，禁用账号立即影响后续请求。
- audit：每次操作独立追加记录，避免共享数组的并发覆盖。

所有读取及目录查询显式使用Blob strong模式。SDK的onlyIfNew不提供可靠条件写入，本实现不将其作为锁，也不依赖跨对象事务。账号开通仅由可信管理员单进程执行，不支持并行创建同一个邮箱；资料ID由服务端随机生成。

2026-10-21按用户要求改为账号或关联邮箱加密码登录，移除验证器输入及后端验证码校验。开通时可指定OFFICER_USERNAME（3至32位字母、数字或下划线，不区分大小写），用户名在独立usernames索引中定位账号；密码不会作为用户名索引保存。会话固定30分钟有效，不做并发续期。旧账号已有的验证器种子不再参与登录，也不下发给浏览器。忘记密码时联系管理员撤销旧账号并重新开通（当前不提供同邮箱复用、在线重置密码）。

登录尝试按账号和5分钟窗口独立记录，超过10次拒绝。该限制不是跨实例原子计数，极端并发边界可能超过阈值；上线前需在Makers安全规则中对登录接口补充限频。其他操作仍有进程内辅助限流，不能将其当成分布式配额控制。

## 文件大小

Makers已实测拒绝7.17MB的旧转发上传，日志为RequestTooLarge；官方云函数请求／响应正文上限为6MB。新路径中，原件从浏览器直传COS，下载也从COS直接交付；Makers只接收受限小JSON并处理索引与授权。

当前普通PUT接口按COS单次接口能力检查文件大小，不自行增加4MiB或6MB业务上限。文件传输仍受签名有效期、COS接口和网络约束；隔离8MiB测试不证明真实云端所有大小和弱网均可用。未提供预览、分片或断点续传。

## 本地运行与账号开通

`CHOIR_STORAGE=local` 使用工作区 `.local/makers-data` 内的加密文件来模拟持久存储，重启后保留；生产环境代码明确禁止local模式。它不能证明云端SDK已经连通。`LOCAL_REVIEW=true` 下的示例登录仍只访问虚构资料，永远不连接坚果云。

在 `apps/workspace` 目录，本地私有环境中设置 `OFFICER_NAME`、`OFFICER_INITIAL_PASSWORD`（至少12字符）和可选 `OFFICER_IS_ADMIN=true`：

```text
node scripts/officer.mjs create 团干邮箱 operations 2027-09-01T00:00:00+08:00
```

部门可选 operations/media/training。账号密码写入 `.local/accounts/<随机ID>.json`，不在终端或聊天显示密码；该文件不能上传Git。首次管理员可用 `node scripts/officer.mjs bootstrap <邮箱> operations <有效期>`，设置OFFICER_NAME并使用CHOIR_STORAGE=makers，该命令生成32字符随机密码并开通管理员。创建前先保存pending交付文件，成功后标记created；pending文件不能视为账号已创建。交付后妥善保管或清理副本。

停用账号：`node scripts/officer.mjs revoke 团干邮箱`。撤销标记不删除、不重新激活。旧会话不能因为另一个函数实例仍运行而恢复有效。

现有网盘文件可用 `scripts/register-resource.mjs` 导入，必须提供真实且有效的管理员会话 `CHOIR_ADMIN_SESSION`，不是任意填写管理员ID。当前网页资料管理页为独立上传入口；查看与关键词编辑在资料列表进行，本批次不提供撤下或删除界面。

## 仍需真实验证

1. 确认唯一Makers项目中官网和工作区域名分流，核对环境变量。
2. 用本地脚本连接该项目Blob，开通一个真实管理员；不要把本地测试账号复制成正式账号。
3. 验证云端邮箱密码登录、退出及跨实例撤销；检查Cookie和私有响应不缓存。
4. 核对COS私有桶、版本控制、受限密钥和CORS，再上传不涉密小PDF及原来失败的7.17MB文件。
5. 核对Blob索引、COS原件、原生附件下载、空关键词、人工编辑和权限；预览继续禁用。
6. 检查临界大小文件、上游超时、异常记录和实际流量扣量。

账号、索引、审计与会话不是自动备份。应备份Blob记录及加密密钥；只备份坚果云不足以恢复权限。追加记录会持续增长；需根据使用情况安排保留/清理方案，尤其是会话、登录尝试和审计记录。本版不自动删除审计或撤销标记。

已有文件批量导入与WebDAV接口流程见 [坚果云索引说明](JIANGUOYUN_INDEXING.md)。导入只读取专用目录元数据，不下载正文或搬动原件；初始索引只向执行导入的管理员开放。超过4MiB的文件可登记，但网站传输禁用。

官方参考：
- https://pages.edgeone.ai/document/blob-storage
- https://pages.edgeone.ai/document/cloud-functions
- https://pages.edgeone.ai/document/framework-nextjs
- https://pages.edgeone.ai/document/edgeone-json
- https://help.jianguoyun.com/?p=2064

## 2026-10-28 线上直传被 CSP 拦截

线上读取 `/login` 和 `/admin/resources` 的响应头，确认策略仅包含 `connect-src 'self'; frame-src 'self'`，没有配置桶域名；同一时刻 COS 对正式工作区域名的 PUT 预检返回 200。因此原件直传会被网页 CSP 拦截，完成核验随后返回未收到原件，页面显示“原件上传未确认完成”。这与最初缺少 COS 配置的错误不同。

修复为在 Next 配置中生成完整公开 CSP，通过构建时常量传给 Edge middleware。只嵌入精确的 COS HTTPS 域名和已有策略，不嵌入凭证，不开放所有 HTTPS 地址或所有桶。新增 `npm run test:csp`：生产构建后启动临时生产服务，清空运行时 COS 配置，检查登录页、上传页的响应策略仍与构建白名单一致，并确认宣传区策略不受影响。部署后仍须重新检查线上响应头并实际上传。
