# 工作区运行说明

最新部署方案见 [Makers部署与存储适配](MAKERS_DEPLOYMENT.md)，该文档替代早期PostgreSQL服务器方案。

公开官网使用Astro，工作区使用Next.js。Makers Blob保存加密的账号、会话、独立文件索引和撤销标记；坚果云保存文件原件。每次访问必须具有有效团干身份，上传另需管理员权限。

本地 `npm run dev` 读取工作区 `.env.local` 的LOCAL_REVIEW设置。示例账号不接入真实文件；真实账号使用密码与TOTP验证器代码。正式部署使用 `CHOIR_STORAGE=makers`、`LOCAL_REVIEW=false` 和HTTPS工作区域名。

限额为上传/下载/PDF预览最大4MiB。撤下资料和撤销账号通过独立标记拒绝后续请求，已下载内容无法收回。不存在绝对防截图、防抓包或防复制保证。

部署前必须完成云端登录、Blob持久化、坚果云文件传输与跨实例权限撤销验证。本地测试通过不等于真实云端联调完成。用户审查前不提交、不推送、不部署。
