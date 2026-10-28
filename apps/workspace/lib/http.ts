import { AccessError } from "./policy.mjs";
import { randomUUID } from "node:crypto";
export function safeError(error: unknown) {
  const e = error as { status?: number; code?: string };
  return Response.json(
    {
      code: e.code || "SERVICE_UNAVAILABLE",
      message: messages[e.code || ""] || "服务暂时不可用，请稍后重试。",
      requestId: randomUUID(),
    },
    {
      status: e.status || 503,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}
const messages: Record<string, string> = {
  LOGIN_FAILED: "账号、邮箱或密码不正确，或账号已失效。",
  INVALID_INPUT: "请核对资料信息和文件。",
  INVALID_PDF: "预览需要有效的PDF文件（最大4MB）。",
  FILE_TOO_LARGE: "文件为空或超过大小限制，上传文件请控制在4MB以内。",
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
  STORAGE_ROOT_NOT_FOUND: "文件存储目录不存在，请核对坚果云目录配置。资料记录已保留。",
  FILE_NOT_READY: "资料尚未准备完成。",
  SESSION_IDLE: "会话已过期，请重新登录。",
  STORAGE_UNAVAILABLE: "文件服务暂时不可用。",
  RATE_LIMIT: "操作过于频繁，请稍后重试。",
};
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const expected =
    process.env.NODE_ENV === "production"
      ? process.env.BETTER_AUTH_URL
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
