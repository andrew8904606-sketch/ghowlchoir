# 中大东团官网与团务工作区

中大东团的官网从招新单页扩展为长期使用的网站，提供团史、演出档案、音乐会专题和招新信息。配套的团务工作区面向团干，用于归档、检索和下载曲谱及活动资料。

[访问官网](https://www.ghowlchoir.top/) · [浏览演出档案](https://www.ghowlchoir.top/performances/)

## 项目亮点

- **演出档案**支持按年份筛选、搜索音乐会和曲目。访客选择播放后，页面才加载哔哩哔哩官方播放器。
- **资料管理**支持原件上传和下载、关键词维护，以及按部门和成员授权。原件通过腾讯云 COS 直传和限时签名下载，资料索引保存在 EdgeOne Makers Blob。
- **智能检索**先查资料索引，遇到模糊线索时尝试改写查询，再核验候选结果。一次固定用例评测中，明确目标题的完整命中从 6/19 提升到 16/19。 [评测方法与限制](docs/SEARCH_AGENT_EVAL_RESULT_2026-11-10.md)
- **统一部署**将 Astro 官网构建产物与 Next.js 工作区合入一个 EdgeOne Makers 项目，在生产环境按子域名分流。

## 本地体验

使用 Node.js 24 和 npm，在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

| 入口 | 可以体验的功能 |
| --- | --- |
| [官网](http://127.0.0.1:4173/) | 浏览团史、演出档案和音乐会专题 |
| [团务工作区](http://127.0.0.1:4174/login) | 选择「以示例团干身份体验」，试用资料搜索、关键词编辑和示例文件下载 |

默认启动方式使用本地示例资料，无需生产账号或云凭证。示例会话仅在本地开发模式下可用。上传和对象存储流程可通过 `npm run test:files` 在模拟环境中验证。

## 代码导航

| 路径 | 内容 |
| --- | --- |
| [`apps/public-site/`](apps/public-site/) | Astro 页面、演出数据和音乐会专题 |
| [`apps/workspace/`](apps/workspace/) | Next.js 工作区、身份与权限、资料库和智能检索 |
| [`packages/design-tokens/`](packages/design-tokens/) | 两个应用共用的颜色变量 |
| [`tests/`](tests/) | 单元测试、文件集成测试和浏览器测试 |

## 检查与构建

```sh
npm run check
npm test
npm run build
```

生产构建产物位于 `apps/workspace/.next`。构建后运行 `node tests/unified-site.mjs` 可验证双域名路由和工作区鉴权。浏览器测试使用本机 Chrome，可通过 `CHROME_PATH` 指定可执行文件。
