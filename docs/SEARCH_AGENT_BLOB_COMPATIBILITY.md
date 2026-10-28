# LangGraph JS 与 Makers Blob 接口兼容性核查

日期：2026-10-28。范围：官方 JavaScript 接口／参考实现、官方 Blob 文档、本项目实际安装的 Blob SDK 与存储封装。状态：已完成接口核查，未实现适配器，未完成真实图恢复或云端测试。

范围澄清：资料索引继续采用 JSON（通过现有加密封装保存到 Blob）。本文“只保存会话 JSON 不够”仅指不能用一份简化业务会话代替 LangGraph 完整检查点；不是禁止 JSON。检查点也可以在完成框架序列化与必要编码后用 JSON 封装保存。用户已明确暂不考虑长期记忆，本文 BaseStore 分析仅保留为接口核查资料，不纳入实现、依赖、工具或验收。

## 1. 结论

**LangGraph JS 不把关系数据库作为 checkpoint 或长期记忆接口的硬性前提。可以为 Makers Blob 实现自定义 CheckpointSaver，以及需要时的 BaseStore。**

这是接口可实现性的结论，不是当前系统已经兼容的结论。Blob 提供持久对象的读写、删除、前缀列举和强一致读取；LangGraph 需要的元数据组织、序列化、历史排序、中间写入及恢复语义由适配器补齐。

适合当前项目的范围是：各检索执行线程独立写入、限定规模的检查点和必要的会话恢复。仅凭 Blob，不能保证多个执行器同时续写同一线程时的互斥、共享记忆的并发合并，或模型／网络调用恰好执行一次。

本项目当前只实现短期会话与澄清续接，暂不考虑长期记忆，不创建 BaseStore 适配器、长期记忆命名空间、个人画像或自动跨会话学习。

## 2. 核查依据与版本边界

- 项目已安装 `@edgeone/pages-blob@0.0.18`；核对其 `dist/index.d.ts`、README 和项目 `lib/store.mjs`。
- 项目尚未安装 LangGraph；本轮核对官方 JS `BaseCheckpointSaver`、`BaseStore`、`MemorySaver` 的 main 分支源码和当前官方文档。源码可能先于 npm 发布，实施前必须锁定包版本并以实际安装的类型及参考实现复核。
- 不将 Python 的 `aput`、`aget_tuple` 等签名套到 JavaScript；不将 LangGraph 库内存储接口与托管 Agent Server 的部署要求混为一谈。

[CheckpointSaver 源码](https://github.com/langchain-ai/langgraphjs/blob/main/libs/checkpoint/src/base.ts)、[MemorySaver 参考实现](https://github.com/langchain-ai/langgraphjs/blob/main/libs/checkpoint/src/memory.ts)、[BaseStore 源码](https://github.com/langchain-ai/langgraphjs/blob/main/libs/checkpoint/src/store/base.ts)、[官方 Blob API](https://pages.edgeone.ai/document/blob-storage)。

## 3. checkpoint 接口逐项映射

官方 JS 基类的核心抽象方法如下；`get` 等便利方法可依赖基类实现。

| 接口 | LangGraph 要求 | Blob 适配方式与注意事项 |
| --- | --- | --- |
| `put(config, checkpoint, metadata, newVersions)` | 保存检查点，返回含定位信息的配置 | 按 thread、checkpoint_ns、checkpoint.id 写独立对象，保留 parentConfig、元数据及 channel 版本信息；未成功落盘不得返回成功 |
| `getTuple(config)` | 取指定检查点，未指定 ID 时按约定找最新，返回 CheckpointTuple | 强一致读对应对象与中间写入；重建 config、checkpoint、metadata、parentConfig、pendingWrites；缺失返回 undefined |
| `list(config, options)` | 异步迭代历史，处理 filter、before、limit | 前缀列举后在适配器排序过滤，正确处理命名空间及配置范围；Blob 列举不是 SQL 查询，可能需多次读取 |
| `putWrites(config, writes, taskId, taskPath?)` | 保存检查点所关联任务的中间输出 | 独立存每个 task 和 write index 的序列化写入，保留 channel、taskPath；不能只存最终状态或 trace |
| `deleteThread(threadId)` | 删除线程的检查点及中间写入 | 遍历线程对应所有命名空间并删除；部分失败要可重试，不宣称已经全部删除 |

官方文档明确 pending writes 用于保留同一 superstep 中已成功节点的输出。[机制说明](https://docs.langchain.com/oss/javascript/langgraph/checkpointers)

### 必须补齐的语义

以下是依据接口和参考实现作出的工程要求，不代表 Blob 原生提供：

1. **采用框架 serializer。** 用 `serde.dumpsTyped` / `loadsTyped` 处理检查点、元数据和写入；类型标签与二进制可编码为 Base64 后再放入现有加密 JSON。只做 JSON.stringify(state) 可能丢失消息类与特殊类型。
2. **保留父链和完整 channel 状态。** 不能只保存业务层的候选列表和会话摘要；摘要应在图状态更新阶段完成，不能由 saver 任意删字段来凑大小。
3. **正确处理 pending writes。** 参考实现按 taskId 和 write index 区分记录，特殊 channel 使用保留索引，普通重复写与特殊写有不同覆盖规则；不能一律追加随机 ID，也不能盲目覆盖所有记录。
4. **保持重放次序。** 当前源码要求按 taskPath、taskId、index 的框架比较规则恢复中间写入，不能依赖 Blob 返回顺序或本地化字符串排序。
5. **处理当前版本附加能力。** 当前基类存在基于父链重建 delta channel 历史的默认逻辑。首版不主动引入 DeltaChannel；若选用它，须验证父链、pending writes 和框架版本相符。
6. **等待持久化结果。** 选择能够在需要恢复的边界确认写入完成的运行配置，失败传播到应用。存储成功不代表外部工具的副作用或计费也实现了原子提交。

## 4. 长期记忆 BaseStore 映射（核查资料，不在当前范围）

JS `BaseStore` 的核心扩展点是 `batch(operations)`。get、put、delete、search、listNamespaces 等公共方法最终转换成操作，由 batch 返回与输入位置对应的结果。删除通过 value=null 的 PutOperation 表达。该接口不是要求应用提供 SQL 事务的声明。[JS 接口来源](https://github.com/langchain-ai/langgraphjs/blob/main/libs/checkpoint/src/store/base.ts)

| 操作 | Blob 可实现程度 | 适配器承担的工作 |
| --- | --- | --- |
| 按 namespace + key 获取／写入／删除 | 可以实现 | 键编码、value、createdAt、updatedAt 等元数据和日期类型恢复 |
| namespace 前缀、条件过滤、limit/offset | 可以实现，小规模较合适 | 前缀列举、读取对象、应用过滤表达式和分页；代价随对象数量增长 |
| listNamespaces 的前后缀与层级限制 | 可以实现 | 从存储键或元数据中还原命名空间，去重并应用匹配规则 |
| `batch` 多操作 | 可以实现接口 | 保持结果位置和约定操作可见性，不能把 Promise.all 当作正确语义，也不宣称跨对象原子事务 |
| 语义查询 query | Blob 不原生提供 | 另加 embedding 和相似度计算／索引；小集合可在应用中扫描向量，性能和一致更新需验证 |

长期记忆是跨会话的信息存储，语义检索是其可选增强，二者不是同一要求。[官方 Store 文档](https://docs.langchain.com/oss/javascript/langgraph/stores)

如将来只实现 KV 和条件查询，应声明为非语义 Store；未实现语义能力时不能收到 query 后静默忽略并宣称已做相似检索。不同记忆条目的独立写入可以分开保存，对同一条目做读取后合并再写入仍可能丢更新。

## 5. 现有封装还不能直接作为适配器

项目 `lib/store.mjs` 已有加密、强一致 get/list、put、delete，可以作为底层对象仓库，不能直接传给 compile({ checkpointer }) 或 compile({ store })。

需要处理的具体差异：

- **键名限制。** 封装仅允许小写字母、数字、斜杠、下划线和连字符；checkpoint_ns 可以为空或包含冒号和竖线。namespace 与 taskId 不能直接拼接到路径。使用可逆的安全编码，或以哈希作路径并在对象内保存原值，保证边界无歧义。
- **二进制与日期。** 当前封装是 JSON 对象，不负责 LangGraph 类型序列化与日期恢复。
- **查询和分页。** 当前 list 只返回所有键，不返回给上层游标、etag、排序或过滤能力；可小规模先扫描，但适配器必须补逻辑，不能假定字典序等于历史顺序。
- **单对象上限。** 加密封装后最多 512,000 字节是本项目自设限制。框架序列化再 Base64、外层加密再 Base64 会继续增加体积；须按真实封装后的大小测试。大对象外置或分块时先写内容再发布可引用的 manifest，失败不能出现可读取的半份检查点。
- **缺少条件写。** 本地已安装 SDK 的 SetOptions 明确标注 onlyIfNew 不受底层执行，不可用于锁和幂等。SDK 没有可依赖的 CAS 写接口；返回 etag 不等于支持 If-Match。

强一致读取解决读到缓存旧值的问题，不等于让“读、比较、写”变成原子操作。[Blob 一致性与 API](https://pages.edgeone.ai/document/blob-storage)

## 6. 建议对象布局与执行约束

```text
search-agent/checkpoints/<thread-key>/<ns-key>/<checkpoint-key>
search-agent/writes/<thread-key>/<ns-key>/<checkpoint-key>/<task-key>/<index-key>
```

这是当前检查点与中间写入的逻辑布局，不创建长期记忆存储。checkpoint 对象保存框架序列化结果、metadata、parentConfig、原始标识和版本信息；write 对象保存 taskId、taskPath、索引、channel、类型标签和序列化值。trace、取消标记与应用状态另存，不能替代这些框架记录。

不以一个共享 latest.json 作为唯一恢复依据。完整列举后由适配器按框架要求选择历史；调用续接明确携带 checkpoint_id。若发生分支，不简单按时间最新合并为同一个当前对话。

### 可支持与不可承诺的并发

- 不同 thread 使用独立键，可同时运行。共享账号不影响这一划分。
- 同一图内部不同任务的中间写入按 task 分开，避免整份 writes 数组的读取改写；重放顺序由框架语义决定。
- 同一个 thread 由多个跨实例执行器并发续写仍有冲突风险，重复的同 task/index 写入亦可能发生竞争。浏览器禁止重复提交、进程内锁和 expectedVersion 只减轻问题，不能解决跨实例竞争。
- 第一版限定同一执行线程为单写者。需要并行探索时在执行开始前建立不同 thread，再显式携带父状态进入独立分支；若无法可靠识别和约束同线程重复执行，不能把该配置判为生产恢复验证通过。
- 若产品要求严格同线程互斥、共享状态原子修改或自动协调恢复，必须获得经验证的条件写／协调机制，或调整存储方案。当前接口审查不能凭空补出这些保证。

## 7. 对此前规格的修正

此前“保存紧凑会话检查点”的表述需要细化：必须先满足框架 CheckpointSaver 的完整语义，再对图业务状态和外置内容控制大小。不能用普通运行事件拼成一个简化 saver。

清理也不能简单按每条记录时间分别删除：仍可恢复的检查点可能依赖较旧父链和 writes。按线程／分支生命周期清理，或实现并验证框架允许的压缩规则；不能删断父链后继续宣称可恢复。

界面所需短期澄清续接只需 checkpointer，不需强行引入 BaseStore。若将来保存跨会话的已核实实体关系，要单独制定来源、有效期和人工覆盖规则，不能把一次模型推断自动升级为长期事实。

## 8. 下一步必须做的兼容性验证

1. 锁定 LangGraph 与 checkpoint 包版本，编译自定义 saver；以该版本 MemorySaver 作为参考对照。
2. 分别验证 put/getTuple/list/deleteThread、命名空间、父链、before/filter/limit、消息和特殊类型序列化。
3. 测试并行节点中一个成功、一个失败：新进程恢复时成功节点的已持久输出可复用，失败节点继续处理；确认 pending writes 次序及重复写规则。
4. 测试 interrupt 后销毁内存、重建实例再 resume；核验显式 checkpoint_id 与分支续接，不能只在一个进程里测试。
5. 注入 get/list/set/delete 失败及分批写入中断；未完整保存时不得返回已可靠挂起。统计写放大、对象大小和实际延迟。
6. 测试同线程重复请求，明确暴露无法保证互斥的边界；不同 thread 互不污染。
7. 最后在真实 Makers Blob 上验证跨实例强一致读取、列举、恢复和生命周期清理。SDK 类型与本地替身不能替代云端实测。
BaseStore 不列入当前验证清单。

**决策：保留 Blob 自定义适配路线，但把它列为需要通过上述验证的工程实现项；不再将“现有 JSON 存储能读写”等同于“LangGraph 持久化已经解决”。**
