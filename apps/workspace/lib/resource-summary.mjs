import { createHash } from "node:crypto";
import { AccessError } from "./policy.mjs";
export const MAX_SUMMARY_CHARACTERS=24000;
export function summaryBinding(resource) {
  return createHash("sha256").update(JSON.stringify([resource.id,resource.documentVersion||null,resource.storageKey||resource.filename])).digest("hex");
}
export function summaryRevision(resource) {
  return resource.summaryRevision||createHash("sha256").update(JSON.stringify([summaryBinding(resource),resource.summary||""])).digest("hex");
}
export function validateSummary(value) {
  if(typeof value!=="string"||value.length>MAX_SUMMARY_CHARACTERS)throw new AccessError("INVALID_SUMMARY",400);
  return value.trim();
}
