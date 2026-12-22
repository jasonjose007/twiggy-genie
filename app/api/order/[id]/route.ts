import { authenticateRequest } from "@/lib/auth";
import { isSameOriginRequest, noStoreHeaders, requestErrorResponse } from "@/lib/http";
import { cancelOrderForUser, getOrderForUser } from "@/lib/order-status";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });
  const { id } = await context.params;

  try {
    return Response.json(await getOrderForUser(profile.id, id), { headers: noStoreHeaders() });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });
  const { id } = await context.params;

  try {
    return Response.json(await cancelOrderForUser(profile.id, id), { headers: noStoreHeaders() });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
