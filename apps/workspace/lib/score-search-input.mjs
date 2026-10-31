import { AccessError } from "./policy.mjs";
export function scoreSearchHint(value) {
  if(value===undefined||value===null)return "";
  if(typeof value!=="string"||value.length>600||/[\x00-\x1f\x7f]/.test(value))throw new AccessError("INVALID_SCORE_SEARCH",400);
  return value.normalize("NFC").trim();
}
export function confirmedScoreSearch(value,category="score") {
  if(value===undefined||value===null)return null;
  if(category!=="score"||typeof value!=="object"||Array.isArray(value)||value.confirmed!==true||
    typeof value.originalTitle!=="string"||!value.originalTitle.trim()||value.originalTitle.length>200||
    typeof value.authorHint!=="string"||value.authorHint.length>300||/[\x00-\x1f\x7f]/.test(value.originalTitle+value.authorHint))
    throw new AccessError("INVALID_SCORE_SEARCH",400);
  return {originalTitle:value.originalTitle.normalize("NFC").trim(),authorHint:value.authorHint.normalize("NFC").trim(),confirmed:true};
}
