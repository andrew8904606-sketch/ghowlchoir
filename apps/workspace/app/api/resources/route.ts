import { requireOfficer } from "../../../lib/session";
import { resourcesFor, publicMetadata } from "../../../lib/resources";
import { safeError, rateLimit } from "../../../lib/http";
import { searchResources } from "../../../lib/library-search.mjs";
export async function GET(request: Request) {
  try {
    const actor = await requireOfficer(request.headers);
    rateLimit(actor.id);
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") || "").slice(0, 1000);
    const page = Math.max(
      1,
      Math.min(100, Number(url.searchParams.get("page")) || 1),
    );
    const resources = searchResources(await resourcesFor(actor), q).map(row => row.resource);
    return Response.json(
      {
        items: resources.slice((page - 1) * 20, page * 20).map(publicMetadata),
        total: resources.length,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return safeError(e);
  }
}
