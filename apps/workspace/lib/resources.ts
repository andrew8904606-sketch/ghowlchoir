import { repository } from "./repository.mjs";
import type { Actor } from "./session";
import { resourceAllowed, AccessError } from "./policy.mjs";
import { readLibraryIndex } from "./library-index.mjs";
import { store } from "./store.mjs";
import { summaryRevision } from "./resource-summary.mjs";
export type Resource = {
  id: string;
  title: string;
  summary: string;
  summaryRevision?: string;
  summarySource?: string;
  summaryReviewRequired?: boolean;
  scoreSearchResult?: {
    status:"lyrics"|"partial"|"sources-only"|"needs-identity";
    work:{title:string;language:string;composer:string;lyricist:string}|null;
    candidates:{title:string;composer:string;lyricist:string;urls:string[]}[];
    sources:{url:string;title:string;kind:"identity"|"lyrics"|"candidate"}[];
  };
  scoreSearch?: {originalTitle:string;authorHint:string;confirmed:true}|null;
  category: "archive" | "score" | "handbook";
  department: string;
  year: string;
  version: string;
  status: string;
  previewMode: "pdf" | "none";
  previewCurrent: boolean;
  filename: string;
  archiveOrigin?:{archive:string;path:string}|null;
  storageKey?: string;
  storageProvider?: string;
  storageBucket?: string;
  storageRegion?: string;
  uploadGrantExpiresAt?: number;
  previewStorageKey?: string;
  mime: string;
  bytes: number;
  allowedUsers?: string[];
  updated: string;
  uploadState?: string;
  source?: string;
  documentVersion?: string;
  generation?: { state:string; method?:string; code?:string; updated?:string; completedAt?:string; sections?:number; tables?:number; textBytes?:number; readingIssues?:string[];searchPhase?:string;scoreOutcome?:string };
  transferBlocked?: boolean;
  sourceMissing?: boolean;
  keywords?: string[];
  keywordItems?: { id: string; value: string; revision?: string; source?: string }[];
  automaticKeywords?: { id: string; value: string }[];
};
export const samples: Resource[] = [
  {
    id: "demo-plan",
    title: "音乐会筹备清单",
    summary:
      "本地示例：从排练统筹、节目确认到演出复盘的工作清单，不含真实团务资料。",
    category: "archive",
    department: "all",
    year: "示例学年",
    version: "v1",
    status: "published",
    previewMode: "pdf",
    previewCurrent: true,
    filename: "示例-音乐会筹备清单.pdf",
    mime: "application/pdf",
    bytes: 0,
    updated: "本地示例",
  },
  {
    id: "demo-handover",
    title: "常务部换届交接指南",
    summary: "本地示例：资料归档、账号清点、权限回收与交接确认。",
    category: "handbook",
    department: "operations",
    year: "示例学年",
    version: "v1",
    status: "published",
    previewMode: "pdf",
    previewCurrent: true,
    filename: "示例-换届交接指南.pdf",
    mime: "application/pdf",
    bytes: 0,
    updated: "本地示例",
  },
  {
    id: "demo-score",
    title: "曲谱下载体验",
    summary:
      "本地示例文件，用于检查仅下载流程；不是正式曲谱，不含任何受版权保护的谱面。",
    category: "score",
    department: "all",
    year: "示例学年",
    version: "v1",
    status: "published",
    previewMode: "none",
    previewCurrent: false,
    filename: "示例-曲谱下载说明.txt",
    mime: "text/plain",
    bytes: 0,
    updated: "本地示例",
  },
];
export async function resourcesFor(actor: Actor): Promise<Resource[]> {
  const rows = actor.mode === "review"
    ? reviewResources(actor)
    : await readLibraryIndex(store(), repository());
  return (rows as Resource[]).filter(row => resourceAllowed(actor, row, "metadata"));
}

export async function getResource(
  actor: Actor,
  id: string,
  view: "full" | "header" | "summary" | "card" = "full",
): Promise<Resource> {
  const r =
    actor.mode === "review"
      ? reviewResources(actor).find((r) => r.id === id)
      : await repository().get(id, view, (resource: Resource) => resourceAllowed(actor, resource, "metadata"));
  if (!r || !resourceAllowed(actor, r, "metadata"))
    throw new AccessError("NOT_FOUND", 404);
  return r;
}
export function publicMetadata(r: Resource) {
  const { storageKey, previewStorageKey, storageProvider, storageBucket, storageRegion, uploadGrantExpiresAt, ...safe } = r;
  return {...safe,summaryRevision:summaryRevision(r)};
}
const local = globalThis as unknown as {
  resourceReviews?: Map<string, { expires: number; items: Resource[] }>;
};
const reviews: Map<string, { expires: number; items: Resource[] }> =
  (local.resourceReviews ??= new Map());
export function reviewResources(actor: Actor): Resource[] {
  for (const [id, entry] of reviews)
    if (entry.expires < Date.now()) reviews.delete(id);
  if (!reviews.has(actor.id))
    reviews.set(actor.id, {
      expires: Date.parse(actor.validUntil),
      items: structuredClone(samples),
    });
  return reviews.get(actor.id)!.items;
}

export async function resourceIndexFor(actor: Actor): Promise<Resource[]> {
  if (
    !actor.admin ||
    !actor.isOfficer ||
    !actor.active ||
    !Number.isFinite(Date.parse(actor.validUntil)) ||
    Date.parse(actor.validUntil) <= Date.now()
  )
    throw new AccessError("ACCESS_DENIED", 403);
  if (actor.mode === "review") return reviewResources(actor);
  return (await repository().list()).filter(
    (r: Resource) =>
      r.department === "all" || r.department === actor.department || r.allowedUsers?.includes(actor.id),
  );
}
