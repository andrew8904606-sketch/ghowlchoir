const notices = {
  BATCH_NETWORK_UNCONFIRMED:["上传结果待确认","连接中断。已取得上传编号时，重试只核对保存，不会再次传送原件到COS。"],
  FILENAME_EXISTS:["已有同名文件","批量上传不会自动覆盖，请修改名称后重试，或使用单文件上传确认覆盖。"],
  DOCUMENT_CHANNEL_BUSY:["解析任务暂时较多","请稍后仅重试摘要；已保存的COS原件无需重新上传。"],
  INVALID_SCORE_SEARCH:["请核对原文曲名","请填写不超过200个字符的原文曲名并确认；作者线索最多300个字符。"],
  INVALID_INPUT: ["请核对填写内容", "请补全资料信息，并检查文件格式和大小后再提交。"],
  FILE_TYPE_NOT_ALLOWED: ["暂不支持这种格式", "请选择上传表单支持的文件格式，或联系管理员协助归档。"],
  INVALID_SCOPE: ["请重新选择访问范围", "可以选择本部门或全体有效团干。"],
  STORAGE_AUTH_FAILED: ["资料库连接需要更新", "坚果云未允许本次访问。请联系管理员检查线上应用密码与目录权限。"],
  STORAGE_NOT_CONFIGURED: ["资料库尚未接通", "请联系管理员完成坚果云连接配置后再试。"],
  CREDENTIAL_ERROR: ["索引存储暂时无法连接", "暂时无法取得索引存储的访问授权，请稍后重试；若持续失败，请联系管理员核对Makers连接配置。"],
  COS_NOT_CONFIGURED: ["原件存储尚未接通", "请联系管理员完成COS连接配置后再上传。"],
  COS_LOCATION_MISMATCH: ["原件位置需要核对", "资料对应的存储桶与当前配置不一致，请联系管理员核对。资料记录已保留。"],
  COS_CONFIG_UNSAFE: ["原件存储配置需要核对", "请联系管理员核对存储桶的私有权限和版本控制设置。"],
  COS_BUCKET_NOT_FOUND: ["原件位置需要核对", "原件存储桶暂时找不到，请联系管理员核对配置。资料记录已保留。"],
  COS_AUTH_FAILED: ["原件存储未允许访问", "请联系管理员核对连接凭证、访问权限及服务状态。"],
  COS_RATE_LIMIT: ["原件存储访问频繁", "请稍后再试，避免连续点击。"],
  COS_TIMEOUT: ["原件存储连接超时", "本次操作未确认完成，请先核对资料列表后再决定是否重试。"],
  COS_UNAVAILABLE: ["原件存储暂时不可用", "请检查网络后重试；如果持续出现，请联系管理员。"],
  COS_FILE_TOO_LARGE: ["文件超出直传范围", "文件超过当前直传接口支持的大小，请联系管理员核对传输方式。"],
  COS_OBJECT_SIZE_MISMATCH: ["文件内容未确认完整", "原件大小与登记不一致，请重新选择文件上传。"],
  UPLOAD_EXPIRED: ["上传授权已过期", "请先核对资料列表，再重新选择文件上传。"],
  UPLOAD_NOT_RECEIVED: ["原件尚未上传完成", "尚未找到本次上传的完整原件，请检查网络后重新上传。"],
  DIRECT_UPLOAD_FAILED: ["原件上传未确认完成", "请检查网络后重试；若持续失败，请联系管理员核对上传授权和跨域设置。"],
  DELETE_UPLOAD_ACTIVE: ["请稍后删除", "这份资料的上传授权尚未到期，暂时无法安全删除。请等待授权到期后重试，原件和资料记录均已保留。"],
  DELETE_UNCONFIRMED: ["删除结果尚未确认", "暂时无法确认原件已删除，资料记录已保留。请稍后重试或联系管理员核实。"],
  DELETE_INDEX_CLEANUP_FAILED: ["原件已删除，记录尚未清理", "文件原件已确认删除，但资料记录暂未移除。请稍后重试删除；再次下载时也会检查并清理失效记录。"],
  DELETE_PROVIDER_UNSUPPORTED: ["这份资料暂不能直接删除", "这份资料仍使用旧存储，请联系管理员核对并删除原件。资料记录已保留。"],
  STORAGE_ROOT_NOT_FOUND: ["资料库目录需要核对", "坚果云中的专用目录暂时找不到，请联系管理员检查目录配置。资料记录已保留。"],
  SOURCE_NOT_FOUND: ["原文件不存在", "无法下载这份原件，已移除失效记录。"],
  MISSING_INDEX_CLEANUP_FAILED: ["原文件不存在", "无法下载这份原件，资料记录暂未移除，请稍后重试。"],
  INVALID_KEYWORD: ["请检查关键词", "请输入不超过200个字的关键词。"],
  KEYWORD_EXISTS: ["已有相同关键词", "请修改关键词，避免重复添加。"],
  KEYWORD_CHANGED: ["关键词已更新", "其他成员修改了这条关键词，请刷新后再操作。"],
  INVALID_SUMMARY:["请检查摘要","摘要最多支持24000个字符，可以留空。"],
  SUMMARY_CHANGED:["摘要或文件已更新","请先复制保留当前输入，再刷新页面核对最新内容。"],
  SUMMARY_TOO_LARGE:["摘要超出存储预算","请精简内容后重试；本次没有截断或保存。"],
  PLATFORM_TRANSFER_LIMIT: ["文件超过传输大小限制", "当前文件传输通道无法传送这么大的文件，重复重试无法解决，请联系管理员调整传输方式。"],
  REVIEW_UPLOAD_UNAVAILABLE: ["请使用团干账号上传", "当前示例身份不保存原件。请完成存储配置并使用团干账号实测上传。"],
  STORAGE_RATE_LIMIT: ["资料库需要稍作休息", "坚果云访问次数暂时达到限制，请稍后再试，避免连续点击。"],
  RATE_LIMIT: ["操作有些频繁", "请稍等一分钟后再试。"],
  STORAGE_TIMEOUT: ["连接等待时间较长", "坚果云暂时未能响应。请稍后重试，上传操作请先检查是否已经归档。"],
  STORAGE_UNAVAILABLE: ["资料库暂时无法连接", "请稍后再试；如果持续出现，请联系管理员。"],
  STORAGE_FULL: ["网盘空间不足", "请联系管理员清理坚果云空间后再上传。"],
  FILE_LOCKED: ["文件正在被使用", "坚果云中的文件暂时被锁定，请稍后重试。"],
  FILE_CONFLICT: ["文件已存在或发生变化", "为避免覆盖已有资料，本次操作已停止，请刷新资料列表后核对。"],
  FILE_CHANGED: ["资料已更新", "请刷新页面，使用最新版本重新操作。"],
  FILE_TOO_LARGE: ["文件超出传输范围", "文件超过当前操作允许的大小，请联系管理员核对传输方式。"],
  LOGIN_REQUIRED: ["请重新登录", "登录状态已失效，请登录团干账号后继续。"],
  SESSION_IDLE: ["请重新登录", "长时间未操作，登录状态已过期。"],
  OFFICER_REQUIRED: ["需要有效的团干身份", "请核对账号有效期，或联系管理员确认权限。"],
  ACCESS_DENIED: ["暂时没有操作权限", "请联系管理员确认这份资料的访问范围。"],
  NOT_FOUND: ["资料暂不可用", "这份资料可能已撤下、源文件已移除，或不在你的访问范围内。"],
  INVALID_PDF: ["这份文件无法预览", "文件可能不是有效的 PDF，请联系管理员核对原件。"],
  FILE_NOT_READY: ["资料尚未准备好", "请稍后刷新，或联系管理员确认归档进度。"],
};
const platformSizeErrors = new Set(["CLOUD_FUNCTION_PAYLOAD_TOO_LARGE", "CLOUD_FUNCTION_RESPONSE_PAYLOAD_TOO_LARGE", "RequestTooLarge"]);
export function fileFeedback(code, requestId) {
  if (platformSizeErrors.has(code)) code = "PLATFORM_TRANSFER_LIMIT";
  const [title, message] = notices[code] || ["暂时未能完成操作", "请检查网络后重试；如果持续出现，请联系管理员。"];
  return { title, message, requestId: typeof requestId === "string" && /^[a-f0-9-]{36}$/.test(requestId) ? requestId : "", login: ["LOGIN_REQUIRED", "SESSION_IDLE"].includes(code) };
}
export async function responseFeedback(response) {
  let data;
  try { data = await response.json(); } catch {}
  return fileFeedback(response.status === 413 ? "PLATFORM_TRANSFER_LIMIT" : data?.code || (response.status === 401 ? "LOGIN_REQUIRED" : response.status === 504 ? "STORAGE_TIMEOUT" : "UNKNOWN"), data?.requestId);
}
