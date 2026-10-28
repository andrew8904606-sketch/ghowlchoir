# 搜索智能体服务方案比较

核查日期：2026-10-27。状态：选型建议，尚未配置密钥、进行付费调用或完成 Makers 实测。

2026-10-28 架构调整：以[搜索智能体架构 v2](SEARCH_AGENT_DESIGN.md)为准。业务使用单一共享账号、完整资料权限；保留登录保护，不设计部门或文件级检索权限。供应商方案需适配状态图、ReAct 循环和可扩展工具体系，不能将智能体限定为内置联网问答。下列价格保留原核查日期，不表示已完成部署或效果验证。

## 1. 建议

优先试验 `deepseek-flash` 加 DeepSeek 独立 Search / Fetch API；千问 Qwen3.7-Plus 加百炼联网作为备选。模型与外部知识工具分别封装，内部全库索引检索、登录保护与结果核验由现有工作区执行。

这是基于接口能力、公开价格和现有部署约束的工程判断，不是模型质量实测结论。没有证据证明任一家在本项目的中文旧称、曲目译名与模糊线索上必然更准。

## 2. 三条主要路线

| 路线 | 官方已提供能力 | 项目接入判断 | 待验证事项 |
| --- | --- | --- | --- |
| DeepSeek Flash + 独立 Search / Fetch | 工具调用、JSON 输出；搜索返回标题、链接、摘要等结构化结果，网页读取返回 Markdown | 可在工作区掌握每次外部查询参数、次数和结果；模型与搜索可分别替换；优先试验 | Makers 出网与耗时、实体关系召回、工具参数及证据准确性 |
| Qwen3.7-Plus + 百炼联网 | Function Calling、结构化输出、联网；可采用 DashScope 或 Responses 等协议 | 可在一个服务商内完成；建议把联网封装为只接收公开知识问题的独立调用，不给联网调用整库上下文 | 协议、地域和模型组合的差异；来源字段和调用计数的实际返回 |
| OpenAI GPT-6.1 Sol + web_search | Responses 支持工具与托管联网，提供来源引用 | 可作为有适用服务地区条件时的对照路线；当前不建议作为本项目默认依赖 | 服务地区、Makers 调用路径、成本与检索质量 |

能力依据：[DeepSeek 工具调用](https://api-docs.deepseek.com/guides/tool_calls/)、[Search / Fetch](https://api-docs.deepseek.com/guides/search/)、[Qwen3.7-Plus](https://help.aliyun.com/zh/model-studio/qwen3-7-plus)、[百炼联网](https://help.aliyun.com/zh/model-studio/web-search)、[OpenAI 模型指南](https://developers.openai.com/api/docs/guides/latest-model)、[OpenAI 联网](https://developers.openai.com/api/docs/guides/tools-web-search)。

OpenAI 官方 API 支持地区列表未列中国大陆，因此当前项目不能仅凭技术上能发出 HTTP 请求便将其认定为可用生产方案。参见[官方支持地区](https://developers.openai.com/api/docs/supported-countries)。

## 3. 公开价格与计算口径

以下不含税费、缓存创建、长上下文加价、额外网页读取或其他平台费用；不使用限时赠送额度作为长期成本依据。模型输入需累计每一轮请求，输出需包含计费的推理输出，不只是最终显示给用户的文字。

| 服务 | 本次核查的标准计费口径 |
| --- | --- |
| DeepSeek Flash | 每百万 token，未缓存输入 $0.15／$0.30、输出 $0.60／$1.20，分别为非高峰／高峰；Search 和 Fetch 各 $0.75／千次成功请求 |
| Qwen3.7-Plus | 北京地域、输入不超过 256K 档：每百万 token 输入 ¥2、输出 ¥8；内置联网北京地域 turbo ¥3／千次、agent ¥4／千次 |
| GPT-6.1 Sol | 短上下文 Standard 每百万 token 输入 $2、输出 $10；web_search $10／千次，搜索内容 token 另按模型价格计费 |

价格依据：[DeepSeek 定价](https://api-docs.deepseek.com/quick_start/pricing/)、[千问模型定价](https://help.aliyun.com/zh/model-studio/qwen3-7-plus)、[百炼联网计费](https://help.aliyun.com/zh/model-studio/web-search)、[OpenAI 定价](https://developers.openai.com/api/docs/pricing)。

DeepSeek 官方说明：通过 Harness、Claude Code、Codex 的部分服务端工具调用当前免收搜索读取费，该部分从北京时间 2026-11-01 00:00 起按次计费；本项目的独立 API 接入直接按标价预算，不假定享有这项临时豁免。

仅作计算示例：一次任务累计 30,000 输入 token、3,000 计费输出 token、2 次搜索，DeepSeek 另读取 1 页，则其费用约为 $0.00855～$0.01485。相同 token 假设下，千问北京 agent 联网 2 次约 ¥0.092；OpenAI 搜索 2 次约 $0.11。这些不同币种的算例不是质量等价比较，也不是实际单次费用或硬上限。若模型多轮重复输入较多或产生更长推理，费用会增加。

百炼文档不同章节的来源支持说明有差异：总览表对 Responses 来源标为不支持，但专门章节给出了 `web_search_call.action.sources`。实现时应以真实响应验证来源可用性；不能依赖模型在文字中自行生成链接。联网地域也显著影响价格，不能将北京价套用到新加坡。

## 4. 独立搜索的补充选项

Tavily 可作为以后替换或对照的搜索服务，与模型分别选择。官方提供每月 1,000 免费 credits，basic 搜索 1 credit、advanced 2 credits；按量价格为 $0.008／credit。网页提取另计。依据：[官方计费](https://docs.tavily.com/documentation/api-credits)。

暂不建议为第一版同时接多家搜索，也不因免费额度就认定其适合中文实体查找。先比较 DeepSeek 的检索质量；若确有漏查，再用同一组问题测试替代服务。

## 5. 接入与验证顺序

1. 保留模型适配器、外部知识适配器、内部检索工具三个边界；第一版只实现一组真实服务。
2. 在工作区服务端编排有限次工具调用，不引入独立服务器、向量数据库或托管内部文件知识库。
3. 准备约 30 条可人工核对的问题，覆盖自然语言、多线索、错别字、旧称／简称／译名、歧义、无结果及联网失败。记录期望文件与允许的候选关系。
4. 测量找回情况、误关联、证据有效性、追问是否必要、端到端耗时、调用次数与真实计费 token；不只比较模型最终回复是否流畅。
5. 在 Makers 实测出网、请求时限、流式状态与取消传播后确定预算。模型和联网价格不能证明函数一定能在时限内完成。
6. 通过样本验证再确定生产默认服务；若 DeepSeek 在样本表现不足，优先比较千问，而不是一开始就引入自动跨服务重试和额外计费。

候选模型的公开能力均满足开始试验的基本条件，实际检索表现和部署可用性尚未得到验证。本轮完成方案比较，不将推荐写成用户已经选定的供应商。
