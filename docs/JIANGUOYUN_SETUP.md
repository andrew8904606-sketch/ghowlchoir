# 坚果云与Makers接入

当前托管环境为腾讯云EdgeOne Makers，不再要求PostgreSQL，也不将SQLite放在云函数临时磁盘上。

完整配置和联调步骤请阅读 [Makers部署与存储适配](MAKERS_DEPLOYMENT.md)。

需要的配置为：Makers工作区项目、持久加密密钥、工作区域名，以及坚果云邮箱、应用密码和专用目录。生产文件索引使用Makers Blob；文件原件留在坚果云。本批次上传、下载改用流式应用转发，取消旧的4MiB应用限制，但不代表已突破Makers平台限制；云端实际可传范围仍需实测。参见[基础功能实施记录](FILE_LIBRARY_IMPLEMENTATION.md)。

本地配置文件为 `apps/workspace/.env.local`，示例为 `.env.example`。不要把密码、Token或整个配置文件发到聊天或Git。

官方WebDAV说明：https://help.jianguoyun.com/?p=2064
