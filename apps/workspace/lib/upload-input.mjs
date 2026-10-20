import { AccessError } from "./policy.mjs";
import { UPLOAD_LIMIT } from "./webdav.mjs";
export async function parseUpload(form, actor) {
  function field(name, max = 200) {
    const v = form.get(name);
    if (typeof v !== "string" || !v.trim() || v.length > max)
      throw new AccessError("INVALID_INPUT", 400);
    return v.trim();
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || file.size > UPLOAD_LIMIT)
    throw new AccessError("FILE_TOO_LARGE", 413);
  const filename = file.name.normalize("NFC");
  if (filename.length > 200 || /[\\/\x00-\x1f]/.test(filename))
    throw new AccessError("INVALID_INPUT", 400);
  const ext = filename
    .toLowerCase()
    .match(/\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|zip|jpg|jpeg|png)$/)?.[1];
  if (!ext) throw new AccessError("FILE_TYPE_NOT_ALLOWED", 415);
  const title = field("title"),
    summary = field("summary", 2000),
    year = field("year", 30),
    version = field("version", 30),
    category = field("category", 20),
    department = field("department", 30),
    preview = field("previewMode", 10);
  if (
    !["archive", "handbook", "score"].includes(category) ||
    !["all", actor.department].includes(department)
  )
    throw new AccessError("INVALID_SCOPE", 403);
  if (!["pdf", "none"].includes(preview))
    throw new AccessError("INVALID_INPUT", 400);
  if (category === "score" && preview !== "none")
    throw new AccessError("SCORE_PREVIEW_FORBIDDEN", 400);
  const data = Buffer.from(await file.arrayBuffer());
  const isPdf = ext === "pdf" && data.subarray(0, 5).toString() === "%PDF-";
  if ((ext === "pdf" || preview === "pdf") && !isPdf)
    throw new AccessError("INVALID_PDF", 415);

  return {
    filename,
    ext,
    title,
    summary,
    year,
    version,
    category,
    department,
    preview,
    data,
    isPdf,
  };
}
