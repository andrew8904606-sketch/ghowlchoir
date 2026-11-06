import { AccessError } from "./policy.mjs";
import { validFilename } from "./library-search.mjs";
export function archivePath(value) {
  if(typeof value!=="string"||value.length>1000||/[\x00-\x1f\x7f\uFFFD]/u.test(value)||/^(?:[\\/]|[a-z]:)/i.test(value))throw new AccessError("ARCHIVE_PATH_INVALID",400);
  const parts=value.normalize("NFC").replace(/\\/g,"/").split("/").filter(p=>p&&p!==".");
  if(!parts.length||parts.length>32||parts.includes(".."))throw new AccessError("ARCHIVE_PATH_INVALID",400);
  return parts.join("/");
}
export function validateArchiveOrigin(value) {
  if(value===undefined||value===null)return null;
  if(typeof value!=="object"||Array.isArray(value)||!validFilename(value.archive)||!/^.+\.zip$/i.test(value.archive))throw new AccessError("ARCHIVE_PATH_INVALID",400);
  return {archive:value.archive.normalize("NFC"),path:archivePath(value.path)};
}
