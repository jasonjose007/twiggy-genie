import { clearSessionCookie, revokeRequestSession } from "@/lib/auth";
import { isSameOriginRequest, noStoreHeaders } from "@/lib/http";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  await revokeRequestSession(request);
  return Response.json(
    { ok: true },
    { headers: noStoreHeaders({ "Set-Cookie": clearSessionCookie() }) },
  );
}
