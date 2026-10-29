# Makers 原件接入验证

当前只准备了独立的原件接收/解析入口，**还没有把生产上传、百炼生成、后台恢复及 Blob 结果提交接起来**。不要把本页验证通过当成完整系统完成。

## 为什么先验证这一段

生产原件已经由浏览器直传 COS；新选的开源解析器在后端执行，需要取得原件。不能把原件重新塞进 Next 云函数请求体，也不默认从 COS 下载。因此新增浏览器到 Makers Agent 的独立分段通道，每个请求正文最多 512 KiB。后台只在任务内存暂存，完成或失败后清空原件，不落 COS 副本或 Blob 原文。

分段只能规避单请求正文过大，不能证明平台一定允许 Agent 的依赖、内存缓存及断开后执行。接下来必须在真实 Makers 部署确认；如果失败，应报告具体失败再调整，不推进依赖这一能力的生产任务。

## 已准备的代码

- `apps/workspace/agents/document-channel/index.ts`：独立 Agent 路由 `/document-channel`，支持 start/chunk/finish/status/delete。只允许正式管理员、同源请求；关闭开关时返回404。
- `apps/workspace/lib/document-ingress.mjs`：每任务原件最多100MiB，分段重试幂等，分段冲突/缺段/越界拒绝；最多32个暂存任务、总预留原件100MiB。5分钟到期按调用清理，Agent实例回收时内存也丢弃。没有持久原件备份，也不承诺跨实例恢复。
- `apps/workspace/app/admin/agent-channel/page.tsx`：验证页面。浏览器只保存任务ID、会话ID等短期元数据，不保存原件；超时或主动清理后移除该浏览器记录。
- `edgeone.json` 增加 agents 目录与最长3600秒设置，保留原 Next 云函数120秒配置。使用普通 handler，不调用平台内置模型或增加框架依赖。

## Makers 操作

1. 将当前代码部署到已有 `ghowlchoir` 项目；仍使用根目录 `apps/workspace`、Next.js、构建 `npm run build`、输出 `.next`。无需新建站点、存储桶或业务空间。
2. 为这次验证设置服务端变量 `CHOIR_AGENT_CHANNEL_PROBE=1`，部署使其生效。保持已有 Blob、COS、账号及加密密钥不变；这个探针不需要百炼 Key。
3. 观察 Makers 是否识别 `agents/document-channel/index.ts`。如果提示 `agents` 配置不支持、打包失败或无法加载依赖，保留具体错误，停止后续接入，不把代理到云函数当作替代。
4. 使用正式管理员登录 `https://workspace.ghowlchoir.top/admin/agent-channel`。平台预览域名按现有 Host 隔离策略只展示官网，不会开放工作区登录；不要临时放宽全部预览域名权限。

## 三个实际检查

1. 先用已验证的策划案 DOCX，确认显示完整接收、片段与表格数量。
2. 用本地提供的 `8MiB文字PDF-接入验证.pdf`。它只含测试标记，没有私人资料。应接收超过6MiB的完整原件，并解析1个片段、0个表格。此文件包含人为填充，只用于请求大小验证，不代表大篇幅 PDF 的解析性能。
3. 再启动一次小 DOCX。原件交付完成后，后台会解析并额外等待15秒。此时关闭页面或浏览器，然后在**2分钟内**用同一浏览器重新登录、打开验证页，点击“核对后台结果”。应显示完成。若任务丢失或无法继续，则说明这一部署行为尚不能满足断开后的要求，不能声称接管成功。

验证页不会调用付费模型、发布资料或修改正式索引。它只能证明同会话短期内的接收/解析与断开行为，不能证明实例回收恢复、持久队列或自动重试。

核对后点击“清理验证记录”；探针关闭时设 `CHOIR_AGENT_CHANNEL_PROBE=0` 并重新部署。未清理的记录仅为短期任务内存及本机ID元数据，不是 Blob 中的全文或调试轨迹。

## 已通过与尚未完成

本地：88项测试、TypeScript检查及Next生产构建通过。新增测试覆盖超过8MiB原件、多分段完整性、幂等、防混入、读取主体隔离、缺段拒绝、后端延续和源缓冲区清零。Next构建不替代 Makers 的 Agent 打包验证。

云端验证通过后，仍需继续实现百炼循环的正式执行器、动态输出预算、文件版本绑定、人工关键词兼容、Blob结果提交、状态展示及终态清理。现有本地模型探针尚不能当作这些能力已经部署。

官方依据：

- https://pages.edgeone.ai/zh/document/agents
- https://pages.edgeone.ai/zh/document/agents-quick-start
- https://pages.edgeone.ai/zh/document/framework-agent
