import { authenticateRequest } from "@/lib/auth";
import { noStoreHeaders } from "@/lib/http";

export async function GET(request: Request) {
  const profile = await authenticateRequest(request);
  return Response.json({ authenticated: Boolean(profile) }, { headers: noStoreHeaders() });
}
