import { authenticateRequest } from "@/lib/auth";
import { noStoreHeaders } from "@/lib/http";
import { listOrdersForUser } from "@/lib/order-status";

export async function GET(request: Request) {
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });
  return Response.json({ orders: await listOrdersForUser(profile.id) }, {
    headers: noStoreHeaders(),
  });
}
