# 中大东团官网

从招新单页扩展的完整官网：公开页面使用Astro编写，构建时合入Next.js团干工作区，最终只部署一个Makers项目。www域名展示官网，workspace域名展示团内工作区。保留现有品牌蓝、暖白撕纸、荧光绿与橙色，以及手绘、照片拼贴风格。

## 本地审查

```text
npm install
npm run dev
```

官网：[http://127.0.0.1:4173/](http://127.0.0.1:4173/)

工作区：[http://127.0.0.1:4174/login](http://127.0.0.1:4174/login)

工作区的“以示例团干身份体验”仅用于本地审查，不访问真实坚果云。Makers生产存储、团干账号与坚果云凭证尚未配置。本地示例PDF不含真实资料。

## 检查与构建

```text
npm run check
npm test
npm run build
npm run test:browser
```

浏览器测试需要开发服务正在运行；默认使用Windows Chrome，可通过CHROME_PATH指定其他路径。统一部署产物是apps/workspace/.next，apps/public-site/dist只是构建中间产物。Makers仅保留一个项目，根目录apps/workspace、框架Next.js。不能将整个仓库作为静态目录托管。

执行 `node tests/unified-site.mjs` 可在构建后验证同一生产服务下的两个域名、跳转和权限。`npm run dev` 仍提供4173官网热更新和4174工作区两个本地开发端口，方便编辑；这不代表生产需要两个项目。最终生产路由由统一测试验证。

## 文件位置

- `apps/public-site/`：公开多页面官网、改写文案、演出与视频数据。
- `apps/workspace/`：受控工作区、文件搜索与上传下载、关键词维护、团干权限、Makers加密索引、COS原件直传与旧网盘适配。
- `packages/design-tokens/`：共享品牌颜色。
- `tests/`：权限与浏览器测试。
- [本地审查指南](docs/LOCAL_REVIEW.md)：审查顺序、已实现与待接入事项。
- [COS接入指南](docs/COS_SETUP.md)：当前原件直传、授权下载、私有桶和本地／Makers配置；[坚果云历史接入](docs/JIANGUOYUN_SETUP.md)保留供旧资料维护。
- [接入与运行说明](docs/OPERATIONS.md)：真实账号、数据库、坚果云与上线门槛。
- [重构规范书](WEBSITE_RECONSTRUCTION_SPEC.md)、[视觉设计规范](DESIGN_SYSTEM.md)。

原招新单页已移入本地归档 `.local/cleanup-archive/legacy-recruitment/`，公开官网源码位于 `apps/public-site/`。2027 音乐会的官网源码位于 `apps/public-site/public/concert-2027/`，统一构建会把所需资源复制到工作区。请勿用 Python 静态服务器暴露整个仓库。

用户内部Word原件未复制到仓库；公开文案只采用选定事实并改写。所有坚果云操作必须有有效团干身份。网站视频仅使用B站官方站外播放器。

2026-10-20：用户已授权最终审查并提交至GitHub。云端工作区与坚果云真实联调仍需完成；推送代码不等于正式内部资料已可上线。

当前文件基础功能与实测边界见 [实施记录](docs/FILE_LIBRARY_IMPLEMENTATION.md)。本批次关闭预览，新上传关键词为空；上传、基础搜索、人工关键词和原件下载已通过本地集成验证。真实云端传输与并发边界仍待核实，未部署本轮改动。
