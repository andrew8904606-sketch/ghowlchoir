import { identity, sessionToken, COOKIE } from "../../../../lib/identity.mjs";
import { sameOrigin, safeError } from "../../../../lib/http";
import { AccessError } from "../../../../lib/policy.mjs";
import { boundedBytes } from "../../../../lib/webdav.mjs";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const suffix = new URL(request.url).pathname.replace("/api/auth/", "");
    const cookie = (value: string, age: number) =>
      `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
    if (suffix === "sign-out") {
      await identity().logout(sessionToken(request.headers));
      return Response.json(
        { ok: true },
        {
          headers: {
            "Set-Cookie": cookie("", 0),
            "Cache-Control": "private, no-store",
          },
        },
      );
    }
    if (suffix !== "sign-in/email") throw new AccessError("NOT_FOUND", 404);
    const data = JSON.parse(
      (await boundedBytes(request.body, 4096)).toString(),
    );
    const token = await identity().login(data.email, data.password, data.code);
    return Response.json(
      { ok: true },
      {
        headers: {
          "Set-Cookie": cookie(token, 1800),
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (e) {
    return safeError(e);
  }
}
