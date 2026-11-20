import { requireOfficer } from "../../../lib/session";
import { getResource, resourcesFor, publicMetadata } from "../../../lib/resources";
import { safeError, rateLimit } from "../../../lib/http";
import { searchResources } from "../../../lib/library-search.mjs";
import { libraryCard } from "../../../lib/library-index.mjs";

const pageSize = 20;

export async function GET(request: Request) {
  try {
    const actor = await requireOfficer(request.headers);
    rateLimit(`library:${actor.id}`, 60);
    const url = new URL(request.url);
    const view = url.searchParams.get("view");
    const rows = await resourcesFor(actor);
    if (view === "overview") {
      return Response.json(
        {
          items: [...rows].sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated)).slice(0, 5).map(libraryCard),
          total: rows.length,
          scores: rows.filter(row => row.category === "score").length,
          handbooks: rows.filter(row => row.category === "handbook").length,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const pageParam = Number(url.searchParams.get("page"));
    const page = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1;
    const category = url.searchParams.get("category");
    const file = url.searchParams.get("file");
    const filtered = rows.filter(row => !category || row.category === category);
    const target = file ? filtered.find(row => row.id === file) : undefined;
    const query = target?.filename ?? (url.searchParams.get("q") || "").slice(0, 1000);
    const matches = searchResources(filtered, query);
    const selection = view === "cards" && url.searchParams.get("selection") === "all";
    const cursor = view === "cards" ? url.searchParams.get("after") : null;
    const anchor = cursor ? matches.findIndex(row => row.resource.id === cursor) : -1;
    const reset = Boolean(cursor && anchor === -1);
    const offset = cursor ? anchor + 1 : (page - 1) * pageSize;
    const slice = selection ? matches : matches.slice(offset, offset + pageSize);
    const items = view === "cards"
      ? slice.map(({ resource }) => selection
          ? { id: resource.id, filename: resource.filename, bytes: resource.bytes, category: resource.category, documentVersion: resource.documentVersion }
          : libraryCard(resource))
      : (await Promise.all(slice.map(async ({ resource }) => {
          try {
            return publicMetadata(await getResource(actor, resource.id));
          } catch (error) {
            if ((error as { status?: number }).status !== 404) throw error;
            return null;
          }
        }))).filter(Boolean);
    return Response.json(
      {
        items,
        hits: selection ? [] : slice.map(row => row.hits),
        total: matches.length,
        next: !selection && offset + slice.length < matches.length ? slice.at(-1)?.resource.id : null,
        reset,
        query,
        file: target?.id,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return safeError(e);
  }
}
