import { AccessError } from "./policy.mjs";
import { randomUUID } from "node:crypto";
export function safeError(error: unknown) {
  const e = error as { status?: number; code?: string; diagnostic?: string };
  const code = e.code || "SERVICE_UNAVAILABLE";
  const status = e.status || 503;
  const requestId = randomUUID();
  const diagnostic=typeof e.diagnostic==="string"&&/^DOCUMENT_[A-Z_]+$/.test(e.diagnostic)?e.diagnostic:undefined;
  if (status >= 500 || diagnostic) console.error(JSON.stringify({ event: "workspace-request-failed", code, requestId, ...(diagnostic?{diagnostic}:{}) }));
  return Response.json(
    {
      code,
      message: messages[code] || "服务暂时不可用，请稍后重试。",
      requestId,
    },
    {
      status,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}
const messages: Record<string, string> = {
  LOGIN_FAILED: "账号、邮箱或密码不正确，或账号已失效。",
  INVALID_INPUT: "请核对资料信息和文件。",
  WECHAT_CODE_INVALID: "请核对活码名称和失效时间。",
  WECHAT_CODE_DELETED: "这条活码已删除，请刷新列表。",
  WECHAT_INVITE_INVALID: "请使用微信生成的普通群邀请链接或群二维码。",
  INVALID_PDF: "预览需要有效的PDF文件（最大4MB）。",
  FILE_TOO_LARGE: "文件超过当前操作允许的大小，请核对传输方式。",
  FILE_TYPE_NOT_ALLOWED: "暂不支持这种文件格式。",
  INVALID_SCOPE: "请选择本部门或全体团干的访问范围。",
  SCORE_PREVIEW_FORBIDDEN: "曲谱只允许下载。",
  STORAGE_AUTH_FAILED: "坚果云未允许本次访问，请联系管理员检查线上凭证和目录权限。",
  STORAGE_FULL: "坚果云空间不足，请联系管理员清理后重试。",
  FILE_LOCKED: "文件暂时被锁定，请稍后重试。",
  STORAGE_TIMEOUT: "坚果云响应超时，请稍后重试。",
  STORAGE_RATE_LIMIT: "坚果云访问频率已达限制，请稍后重试。",
  SOURCE_NOT_FOUND: "坚果云中未找到文件或专用目录。",
  FILE_CONFLICT: "文件已存在，未覆盖已有内容。",
  FILENAME_EXISTS: "已有完全同名文件，请修改名称或确认覆盖。",
  KEYWORD_CHANGED: "这条关键词已被其他成员修改，请刷新后重试。",
  INVALID_KEYWORD: "请输入不超过200个字的关键词。",
  KEYWORD_EXISTS: "已有相同关键词。",
  INCOMPLETE_UPLOAD: "文件未完整上传，请检查网络后重试。",
  PLATFORM_TRANSFER_LIMIT: "本次传输超过服务允许的范围，未能完成。",
  REVIEW_UPLOAD_UNAVAILABLE: "示例身份无法上传原件，请使用已配置的团干账号进行实测。",
  MISSING_INDEX_CLEANUP_FAILED: "原文件不存在，记录暂未移除。请稍后重试。",
  LOGIN_REQUIRED: "请先登录团干账号。",
  OFFICER_REQUIRED: "需要有效的团干身份。",
  NOT_FOUND: "未找到可访问的资料。",
  ACCESS_DENIED: "此操作不在你的权限范围内。",
  STORAGE_NOT_CONFIGURED: "资料库尚未接入。",
  CREDENTIAL_ERROR: "暂时无法取得索引存储的访问授权，请稍后重试；若持续失败，请核对Makers连接配置。",
  COS_NOT_CONFIGURED: "原件存储尚未接通，请联系管理员完成COS配置。",
  COS_LOCATION_MISMATCH: "原件所在存储桶与当前配置不一致，资料记录已保留，请联系管理员核对。",
  COS_CONFIG_UNSAFE: "原件存储配置需要核对，请使用私有且未开启版本控制的专用存储桶。",
  COS_BUCKET_NOT_FOUND: "原件存储桶不存在，请联系管理员核对配置。资料记录已保留。",
  COS_AUTH_FAILED: "原件存储未允许本次访问，请联系管理员核对凭证、权限及服务状态。",
  COS_RATE_LIMIT: "原件存储访问频繁，请稍后再试。",
  COS_TIMEOUT: "原件存储连接超时，请稍后核对结果再重试。",
  COS_UNAVAILABLE: "原件存储暂时不可用，请稍后重试。",
  COS_FILE_TOO_LARGE: "文件超过当前直传接口支持的大小。",
  COS_OBJECT_SIZE_MISMATCH: "文件大小与上传登记不一致，请重新选择文件上传。",
  UPLOAD_EXPIRED: "本次上传授权已过期，请核对资料列表后重新上传。",
  UPLOAD_NOT_RECEIVED: "原件尚未上传完成，请检查网络后重新上传。",
  STORAGE_ROOT_NOT_FOUND: "文件存储目录不存在，请核对坚果云目录配置。资料记录已保留。",
  FILE_NOT_READY: "资料尚未准备完成。",
  SESSION_IDLE: "会话已过期，请重新登录。",
  STORAGE_UNAVAILABLE: "文件服务暂时不可用。",
  RATE_LIMIT: "操作过于频繁，请稍后重试。",
};
export async function smallJson(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json") || !request.body) throw new AccessError("INVALID_INPUT", 400);
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 16384) { await reader.cancel(); throw new AccessError("INVALID_INPUT", 400); }
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data;
  } catch { throw new AccessError("INVALID_INPUT", 400); }
}
export function sameOrigin(request: Request, env = process.env) {
  const origin = request.headers.get("origin");
  const expected =
    env.NODE_ENV === "production"
      ? env.BETTER_AUTH_URL
      : `http://${request.headers.get("host")}`;
  if (!origin || origin !== expected)
    throw new AccessError("INVALID_ORIGIN", 403);
}
const g = globalThis as unknown as {
  rateBuckets?: Map<string, { count: number; expires: number }>;
};
const buckets = (g.rateBuckets ??= new Map());
export function rateLimit(id: string, max = 30) {
  const now = Date.now();
  for (const [key, b] of buckets) if (b.expires < now) buckets.delete(key);
  const b = buckets.get(id) || { count: 0, expires: now + 60000 };
  if (++b.count > max) throw new AccessError("RATE_LIMIT", 429);
  buckets.set(id, b);
}
