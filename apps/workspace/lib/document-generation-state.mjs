// Shared display contract. No credentials or runtime configuration in this module.
export const DOCUMENT_FORMATS = ["pdf", "docx", "doc", "xlsx", "txt", "md"];
export function initialGeneration(filename, bytes, configured, category) {
  if(category==="score")return configured?{state:"waiting_file",method:"score-search"}:{state:"not_configured",code:"DOCUMENT_MODEL_NOT_CONFIGURED",method:"score-search"};
  if (!DOCUMENT_FORMATS.includes(filename.split(".").at(-1).toLowerCase())) return { state: "unsupported", code: "DOCUMENT_FORMAT_UNSUPPORTED" };
  if (bytes > 100 * 1024 * 1024) return { state: "unsupported", code: "DOCUMENT_TOO_LARGE" };
  return configured ? { state: "waiting_file" } : { state: "not_configured", code: "DOCUMENT_MODEL_NOT_CONFIGURED" };
}
export const generationActive = state => ["receiving", "parsing", "generating", "saving", "searching"].includes(state);
export function generationMessage(job) {
  if(job?.state==="waiting_file"&&job.method==="score-search")return "原件已保存，准备联网查找词曲作者与歌词。";
  if(job?.state==="searching"&&job.searchPhase)return ({"query-plan":"正在整理曲名与作者线索。",identity:"正在查证作品及原文曲名。","identity-retry":"正在换用原文名称或出版社资料查证作品。",lyrics:"正在检索原文歌词并核对网页正文。","lyrics-retry":"正在补查缺失段落和其他歌词来源。"})[job.searchPhase]||"正在查找曲谱资料。";
  if(job?.state==="complete"&&job.scoreOutcome)return ({lyrics:"曲谱检索结果已保存，请核对歌词来源。",partial:"已保存部分歌词及来源，缺失内容可在资料页补充检索。","sources-only":"已保存作品资料，但尚未找到可核验的歌词正文。","needs-identity":"本轮检索已结束，请到资料页选择候选作品或补充线索。"})[job.scoreOutcome]||"曲谱检索结果已保存。";
  return ({ waiting_file: "原件已保存，等待交付解析内容。", receiving: "正在接收用于解析的文件，请保持页面打开。",
    searching:"正在联网查找词曲作者与歌词，结果需要人工复核。",
    parsing: "文件已交付后台，正在提取文字。", generating: "文字已提取，正在生成摘要与关键词。", saving: "正在保存生成结果。",
    complete: "摘要与关键词已生成并保存。", failed: "自动整理未完成，原件已保留。", interrupted: "处理已中断，需要重新选择原件重试。",
    unsupported: "这种文件或文件大小暂不支持自动整理，原件已保存。", not_configured: "自动整理尚未配置百炼服务，原件已保存。",
  })[job?.state] || "这份资料尚未启动自动整理。";
}
export function generationFailure(code) {
  return ({ DOCUMENT_MODEL_NOT_CONFIGURED: "请联系管理员配置百炼服务后重试。",
    SCORE_SEARCH_AUTH:"搜索凭证不可用，请检查 Makers 中的 TAVILY_API_KEY；无需重新上传原件。",
    SCORE_SEARCH_RATE_LIMIT:"网页搜索达到限额，请稍后重试或检查 Tavily 配额；无需重新上传。",
    SCORE_SEARCH_TIMEOUT:"网页搜索超时，可稍后在资料页重新检索，无需重新上传原件。",
    SCORE_SEARCH_UNAVAILABLE:"网页搜索暂不可用，原件已保留，请稍后重新检索。",
    DOCUMENT_CHANNEL_BUSY:"当前解析任务暂时较多，请稍后仅重试摘要；COS原件已保存，无需重新上传。",
    DOCUMENT_SEARCH_UNCONFIRMED:"未能确认联网搜索已执行，本次未保存曲谱简介，请稍后重试或手动填写。",
    SERVICE_UNAVAILABLE:"自动整理服务暂时不可用，原件已保存。请稍后重试。",
    NOT_FOUND:"整理入口暂时无法确认这份资料，请将问题编号提供给管理员核对。",
    DOCUMENT_AGENT_REQUEST_INVALID:"解析服务的请求接口不兼容，请联系管理员核对部署版本。",
    DOCUMENT_AGENT_STORAGE_NOT_CONFIGURED:"解析服务未取得资料库配置，请联系管理员核对部署环境。",
    DOCUMENT_AGENT_BODY_UNSUPPORTED:"解析服务未能识别传输数据，请刷新页面后重新选择原件。",
    DOCUMENT_CHANNEL_NETWORK:"文件整理连接中断，请核对处理状态后重试。",
    DOCUMENT_NO_READABLE_TEXT: "未提取到可读文字；扫描件和图片型 PDF 暂不支持。",
    DOCUMENT_PASSWORD_REQUIRED: "请先解除文件密码保护。", DOCUMENT_ENCODING_UNSUPPORTED: "请将文本保存为 UTF-8 后重试。",
    DOCUMENT_FORMAT_UNSUPPORTED: "当前支持文字型 PDF、DOCX、DOC、XLSX、TXT 和 Markdown。",
    DOCUMENT_TOO_LARGE: "自动整理目前最多处理 100 MB 的原件。", DOCUMENT_SOURCE_MISMATCH: "所选文件与已保存的原件不一致，请选择上传时的同一份文件。",
    DOCUMENT_SOURCE_UNVERIFIED: "旧文件未登记内容校验值，请重新上传原件以启用自动整理。",
    DOCUMENT_STATUS_UNAVAILABLE: "暂时无法查询进度，请稍后刷新处理状态；原件已保留。",
    FILE_CHANGED: "文件已更新或移除，本次结果没有写入新版本。", DOCUMENT_CHANNEL_TASK_NOT_FOUND: "临时文件已被回收，请重新选择原件重试。",
    DOCUMENT_GENERATION_RUNNING: "同一份文件正在处理，请稍后刷新结果。", DOCUMENT_MODEL_AUTH: "百炼凭证或模型权限不可用，请联系管理员核对。",
    DOCUMENT_MODEL_RATE_LIMIT: "百炼请求受到限流，请稍后重试。", DOCUMENT_MODEL_TIMEOUT: "百炼响应超时，请稍后重试。",
    DOCUMENT_OUTPUT_BUDGET: "完整结果无法放入存储预算，本次未截断或保存不完整摘要。",
    DOCUMENT_CONTEXT_LIMIT: "文档超过当前单任务模型上下文预算，本次未跳过内容生成摘要。",
    DOCUMENT_MODEL_LIMIT: "模型未在限定步骤内完成整理，请稍后重试。",
    DOCUMENT_MODEL_INVALID_OUTPUT: "模型没有返回可用结果，本次未保存。",
    DOCUMENT_READ_INCOMPLETE: "模型未完整读取材料，本次未保存不完整结果。",
    DOCUMENT_TEXT_TOO_LARGE: "提取文字超过当前处理上限。", DOCUMENT_PARSE_FAILED: "文件解析失败，请核对文件是否可以正常打开。",
  })[code] || "请稍后重新选择原件重试；若持续失败，请将问题代码提供给管理员。";
}
