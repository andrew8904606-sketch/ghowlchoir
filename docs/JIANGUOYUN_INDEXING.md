# 坚果云已有文件索引与接口

网站使用坚果云官方WebDAV服务https://dav.jianguoyun.com/dav/，不是公开分享链接。用户名和第三方应用密码只在后端或受控本地管理工具中使用。

## 已有文件导入

在apps/workspace目录运行scripts/index-existing.mjs，依赖Python 3标准库解析WebDAV XML。

1. 私有配置使用CHOIR_STORAGE=makers、正确的MAKERS_PROJECT_ID和API Token、正式管理员账号密码。
2. `node scripts/index-existing.mjs scan`：先登录并验证有效管理员，用PROPFIND Depth:1逐目录读取文件名、大小、类型、修改时间和ETag，不执行GET或修改原件。仅遍历JIANGUOYUN_ROOT下面，不读取账号其他目录。最多500个目录，逐目录保存断点，24小时内可续扫；单目录达到750条则停止并报告可能截断，不冒充完整扫描。
3. 扫描清单保存在.local/dav-inventory/inventory.json，含内部文件名称，禁止上传Git。
4. `node scripts/index-existing.mjs import`：读取24小时内的同项目同目录完整清单，生成独立加密索引。按存储路径稳定去重，重跑不会复活已撤下文件。

曲库/曲谱目录归为曲谱；其他文件按目录名称做基础分类。不推断学年或文件正文，未知学年标“待整理”。首次导入全部设置为指定管理员账号可见、禁止在线预览。视频与未支持格式不导入。超过4MiB的文件仍保留索引，但网站显示传输限制并阻止下载请求；不会偷偷提供网盘公开直链。

existing/是后端索引的虚拟前缀，实际读取时去掉它，定位专用目录内原文件。它不能用于上传覆盖原件。文件路径不能由浏览器直接提供，浏览器只能用随机资源ID调用经鉴权的读取接口。

## 网页上传

浏览器POST /api/admin/uploads，发送文件及标题、分类、授权范围等。后端验证同源、有效团干及管理员身份、格式和大小，在Makers加密索引中预留记录，再用MKCOL创建分类子目录、PUT上传随机文件名，重新核实身份后发布索引。失败记录保持不可读，不自动删除不确定的网盘写入。曲谱不允许设置预览。

## 网页列表、预览与下载

- GET /api/resources读取Makers索引并按账号权限筛选，不在每次打开页面时扫描整个网盘。
- GET /api/resources/:id/download先校验会话和文件权限，再以GET从坚果云取得原件，等待后再次校验权限，通过后由网站返回附件。没有向浏览器下发网盘密码或公开分享地址。
- GET /api/resources/:id/preview仅允许已授权的非曲谱PDF，后端校验PDF签名，前端PDF.js站内渲染。曲谱始终拒绝预览。
- DELETE /api/admin/resources写入撤下标记，只改变网站可见性，不删除网盘原件。

官方文档：https://help.jianguoyun.com/?p=2064 。免费版WebDAV请求配额、分页及大小限制以该文档为准；网站另受云函数请求/响应限制，当前采用4MiB上限。
