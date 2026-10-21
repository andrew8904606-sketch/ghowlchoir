export class AccessError extends Error {
  constructor(code, status = 403) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
export function officerAllowed(actor, now = Date.now()) {
  return (
    !!actor &&
    actor.active === true &&
    actor.isOfficer === true &&
    Number.isFinite(Date.parse(actor.validUntil)) &&
    Date.parse(actor.validUntil) > now
  );
}
export function resourceAllowed(actor, resource, action) {
  if (!officerAllowed(actor) || resource.status !== "published") return false;
  if (
    resource.department !== "all" &&
    resource.department !== actor.department &&
    !resource.allowedUsers?.includes(actor.id)
  )
    return false;
  if (action === "preview")
    return (
      resource.category !== "score" &&
      resource.previewMode === "pdf" &&
      resource.previewCurrent === true
    );
  return action === "metadata" || action === "download";
}
export function safeStorageKey(key) {
  if (
    typeof key !== "string" ||
    !key ||
    key.length > 500 ||
    key.includes("\\") ||
    key.includes("%") ||
    key.includes(":") ||
    key.startsWith("/") ||
    /[\x00-\x1f]/.test(key)
  )
    throw new AccessError("INVALID_STORAGE_KEY", 400);
  if (key.split("/").some((p) => !p || p === "." || p === ".."))
    throw new AccessError("INVALID_STORAGE_KEY", 400);
  if (!["scores", "archives", "handbooks", "existing"].includes(key.split("/")[0]))
    throw new AccessError("STORAGE_OUTSIDE_SCOPE", 400);
  if (key === "existing") throw new AccessError("INVALID_STORAGE_KEY", 400);
  return key.split("/").map(encodeURIComponent).join("/");
}
export function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2]))
    throw new AccessError("INVALID_RANGE", 416);
  let start, end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (suffix <= 0) throw new AccessError("INVALID_RANGE", 416);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= size ||
    end < start
  )
    throw new AccessError("INVALID_RANGE", 416);
  return { start, end };
}
export function isLoopbackHost(host) {
  return /^(127\.0\.0\.1|localhost)(:4174)?$/.test(host || "");
}
export function reviewEnabled(env, host) {
  return (
    env.NODE_ENV !== "production" &&
    env.LOCAL_REVIEW === "true" &&
    isLoopbackHost(host)
  );
}
