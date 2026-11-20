import { requireOfficer } from "../../../../lib/session";
import { getResource, publicMetadata } from "../../../../lib/resources";
import { safeError, rateLimit } from "../../../../lib/http";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireOfficer(request.headers);
    rateLimit(`library-detail:${actor.id}`, 60);
    const { id } = await params;
    const resource = await getResource(actor, id);
    return Response.json(
      { item: publicMetadata(resource) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return safeError(error);
  }
}
