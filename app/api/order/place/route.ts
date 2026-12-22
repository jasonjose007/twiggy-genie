import { authenticateRequest } from "@/lib/auth";
import { placeSimulatedOrder } from "@/lib/order-service";
import { assertAllowedKeys, isSameOriginRequest, noStoreHeaders, readJsonObject, requestErrorResponse } from "@/lib/http";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, ["confirmationId"]);
    if (typeof body.confirmationId !== "string") {
      return Response.json({ error: "confirmationId is required" }, { status: 400 });
    }
    return Response.json(await placeSimulatedOrder(profile, body.confirmationId), {
      status: 201,
      headers: noStoreHeaders(),
    });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
