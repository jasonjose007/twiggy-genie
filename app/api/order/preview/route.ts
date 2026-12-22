import { authenticateRequest } from "@/lib/auth";
import { createOrderPreview } from "@/lib/order-service";
import { assertAllowedKeys, isSameOriginRequest, noStoreHeaders, readJsonObject, requestErrorResponse } from "@/lib/http";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, []);
    return Response.json(await createOrderPreview(profile), {
      status: 201,
      headers: noStoreHeaders(),
    });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
