# COS 原件存储接入

日期：2026-10-28。网站和登录仍使用当前 Makers 项目，账号、索引和关键词继续放在现有 Makers Blob。这里仅配置文件原件的 COS 存储。

## 1. 创建专用存储桶

进入 [腾讯云 COS 控制台](https://console.cloud.tencent.com/cos)，创建一个专用桶：

- 地域可选广州 `ap-guangzhou`；最终以用户位置和控制台报价决定。
- 权限：**私有读写**。不要添加向所有人或匿名用户开放的桶策略，也不要将对象单独设置为公开。
- 存储类型：标准存储。
- **不启用版本控制**。已经启用过再暂停的桶也不适用于本实现，需使用一个从未启用版本控制的新桶。
- 初期不开启 CDN、全球加速、跨地域复制、自动归档或会删除正式原件的生命周期规则。

浏览器直传和授权下载使用 COS 自动生成的默认 HTTPS 域名，不需要配置自定义源站域名、DNS 或额外证书。

保存完整桶名（包含末尾 APPID）和地域，例如 `ghowl-files-1250000000`、`ap-guangzhou`。示例不是实际账号信息。COS 会按实际存储、请求和下载量计费，费用提醒不等于硬性预算封顶。

## 2. 配置浏览器跨域规则

在该桶的安全管理／跨域访问 CORS 设置中添加：

| 配置 | 值 |
| --- | --- |
| 来源 Origin | `https://workspace.ghowlchoir.top`；本地联调另加 `http://127.0.0.1:4174` |
| 方法 | `PUT`、`GET`、`HEAD` |
| 允许请求头 | `content-type`、`x-cos-forbid-overwrite` |
| 暴露响应头 | `ETag`、`Content-Length`、`Content-Disposition`、`x-cos-request-id` |
| 预检缓存时间 | 600 秒 |
| 返回 Vary: Origin | 如控制台提供该项，开启 |

来源包含协议和本地端口，不填写 `*`。不要求浏览器携带腾讯云账号 Cookie；上传地址中的临时签名负责授权。

当前代码会把所配置桶的确切 HTTPS 域名加入工作区 CSP，无需将整个互联网加入允许范围。修改桶或地域配置后重启本地服务，并为 Makers 创建新部署。

官方参考：[网页直传](https://cloud.tencent.com/document/product/436/9067)、[跨域设置](https://intl.cloud.tencent.com/ind/document/product/436/13318)。

## 3. 创建受限的服务端访问密钥

在腾讯云 CAM 访问管理中创建专用子用户／服务用户和 API 密钥，将权限限定到本桶及本应用的 `archives/` 原件前缀。不使用主账号全权限密钥。

当前程序需要：

| 权限 | 用途 |
| --- | --- |
| `cos:GetBucketACL`、`cos:GetBucketVersioning` | 核对私有权限和禁止覆盖的前提 |
| `cos:HeadBucket` | 原件不存在时先排除桶配置错误 |
| `cos:PutObject` | 授予单个对象的上传权限 |
| `cos:HeadObject` | 上传完成后核对大小、下载前检查原件 |
| `cos:GetObject` | 签发下载地址 |
| `cos:DeleteObject` | 清理覆盖后的旧原件 |
| STS `GetFederationToken` | 生成仅可 PUT 本次对象且限制大小的临时授权 |

可在 CAM 自定义用户策略中参考以下结构，将 `APPID`、`BUCKET`、地域全部替换为实际值。`BUCKET` 是含 APPID 后缀的完整桶名；`APPID` 是该后缀数字，不是 Makers 项目 ID。此策略不应附加到匿名桶策略中。

```json
{
  "version": "2.0",
  "statement": [
    {
      "effect": "allow",
      "action": ["cos:GetBucketACL", "cos:GetBucketVersioning", "cos:HeadBucket"],
      "resource": ["qcs::cos:ap-guangzhou:uid/APPID:BUCKET"]
    },
    {
      "effect": "allow",
      "action": ["cos:PutObject", "cos:HeadObject", "cos:GetObject", "cos:DeleteObject"],
      "resource": ["qcs::cos:ap-guangzhou:uid/APPID:BUCKET/archives/*"]
    },
    {
      "effect": "allow",
      "action": ["sts:GetFederationToken"],
      "resource": ["*"]
    }
  ]
}
```

最后一项是 STS 接口调用权限，COS 原件访问仍由前两项及每次生成的单对象临时策略限定。实际账号策略校验和临时权限交集需要真实联调；如果服务拒绝某个动作，应核对拒绝动作及资源，不能直接改成所有云产品的全权限。

官方参考：[对象元数据权限](https://cloud.tencent.com/document/product/436/46387)、[桶存在性查询](https://cloud.tencent.com/document/api/436/7735)、[STS API](https://cloud.tencent.cn/document/product/1312/48195)。

## 4. 填入本地和 Makers 配置

本地私有文件：`apps/workspace/.env.local`。Makers 配置位置为现有项目的服务端环境变量。

```dotenv
COS_BUCKET=完整桶名
COS_REGION=ap-guangzhou
COS_SECRET_ID=专用子用户的SecretId
COS_SECRET_KEY=专用子用户的SecretKey
COS_UPLOAD_TTL_SECONDS=1800
COS_DOWNLOAD_TTL_SECONDS=1800
```

保留原有 `CHOIR_STORAGE=makers`、Makers 项目和命名空间、`BETTER_AUTH_SECRET` 等值，不重新创建账号库，不更换加密密钥。生产 `BETTER_AUTH_URL` 仍为 `https://workspace.ghowlchoir.top`，本地仍为 `http://127.0.0.1:4174`。

`COS_SECRET_ID`、`COS_SECRET_KEY` 只能放在服务端环境变量中，不加 `NEXT_PUBLIC_`，不发到聊天、不提交 Git。上传 URL 使用短期权限，下载 URL 是限时、单对象的签名，不持久化到索引。

原坚果云配置暂时保留，仅用于旧资料读取／核对；新上传只走 COS。2026-10-28 只读核对正式 Blob，`resources` 记录数和已发布资料数均为 0，本轮没有已登记原件需要迁移，也没有删除坚果云资料。这次检查没有扫描坚果云未登记的内容，不意味着整个坚果云账号为空。

## 5. 验收

1. 配置完成后重启本地服务，以现有团干账号登录。未配置完成时上传会明确提示原件存储尚未接通。
2. 上传一个不涉密小文件，再上传原来失败的 7.17 MB PDF；核对新文件关键词为空、检索和人工关键词正常。
3. 下载文件到本地，核对文件名、字节数及内容。浏览器网络中，原件 PUT 和 GET 应访问 COS 域名，Makers 只接收小 JSON 并签发地址。
4. 验证同名确认先于上传、覆盖保留人工关键词、无权限请求拒绝，以及过期、跨域和权限错误的自然语言提示。
5. 真实 COS 验证通过后部署到现有 Makers 项目，在正式环境重复测试。隔离测试通过不代表真实 CAM、STS 和 CORS 已通过。

原件已上传而索引提交结果不明时，不自动重新上传或立即删除原件。操作记录支持同一页面“重试保存”，不保存关闭页面后的草稿。因上传授权仍可能有效，旧原件或失败原件的清理可能延期；待清理状态保存在 Blob，本轮未启用自动清理任务。

已签发的下载链接在有效期内可被持有者使用；退出工作区不会立即撤销该地址。授权前错误由网页提示，交付后中断或本地磁盘错误由浏览器下载管理器处理。不提供预览。

## 6. 本轮实测状态（2026-10-28）

本地工作区连接真实 COS 与现有 Makers Blob 的完整网页流程已通过：8 MiB 浏览器直传、空关键词索引发布、关键词增删改、基础搜索与重复词去重、中文文件名的原生附件下载及内容一致性、同名确认先于上传、覆盖保留人工关键词并更新上传时间。Makers 上传接口实测仅接收小 JSON，最大 171 字节。临时测试账号、索引、操作和原件均已清理。

最初两个域名的 CORS 预检返回 403，用户补齐规则后均返回 200。期间 Makers Blob 出现过 `COS_ERROR`／`CREDENTIAL_ERROR`，复查及重试后恢复，需留意正式环境是否重现。独立 COS 传输和完整网页验证均为本地服务测试，尚未在 Makers 新部署中验收。生产环境需同步 COS 配置并部署当前代码后，重复上传和下载测试。

## 7. 删除功能与新上传路径

新增删除确认入口，确认后由后台 DELETE COS 原件，HEAD 确认不存在且桶正常，再移除网页索引。COS 删除失败保留资料并提示原因；索引清理失败明确提示原件已删、记录待清理。无回收站。

新上传采用 `archives/incoming/` 临时前缀，完成后通过 COS 同桶 CopyObject 转存到 `archives/` 正式键，再清理临时对象；临时上传签名无法写正式键，因此不会因旧上传地址仍有效而恢复已删正式原件。所需权限为现有 GetObject、PutObject、HeadObject、DeleteObject，现有 `archives/*` 范围已覆盖；无需新域名或浏览器跨域请求头。内部复制产生相应读写请求与短期临时存储占用。异常遗留对象按操作记录维护，未新增自动清理任务。

旧流程已经上传的文件保留可读、可下载；若其 PUT 授权尚未到期，删除入口会提示等待到期后重试。新流程上传的文件可在发布后立即删除。真实 COS 的内部复制、删除及旧地址隔离已通过专用小文件测试，新增代码部署后仍需在正式网页验收。
