import { createReviewSession, dropReviewSession } from "../../../lib/session";
import { sameOrigin, safeError, rateLimit } from "../../../lib/http";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    rateLimit("review-entry", 10);
    const token = createReviewSession(request.headers.get("host"));
    return Response.json(
      { ok: true },
      {
        headers: {
          "Set-Cookie": `choir-review=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600`,
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (e) {
    return safeError(e);
  }
}
export async function DELETE(request: Request) {
  try {
    sameOrigin(request);
    const token = /(?:^|;\s*)choir-review=([a-f0-9]{64})/.exec(
      request.headers.get("cookie") || "",
    )?.[1];
    if (token) dropReviewSession(token);
    return Response.json(
      { ok: true },
      {
        headers: {
          "Set-Cookie":
            "choir-review=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
        },
      },
    );
  } catch (e) {
    return safeError(e);
  }
}
