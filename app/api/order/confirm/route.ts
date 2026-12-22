import { authenticateRequest } from "@/lib/auth";
import { confirmOrderPreview } from "@/lib/order-service";
import { assertAllowedKeys, isSameOriginRequest, noStoreHeaders, readJsonObject, requestErrorResponse } from "@/lib/http";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, ["confirmationId", "secondApproval"]);
    if (typeof body.confirmationId !== "string"
      || (body.secondApproval !== undefined && typeof body.secondApproval !== "boolean")) {
      return Response.json({ error: "confirmationId and an optional boolean secondApproval are required" }, { status: 400 });
    }
    const result = await confirmOrderPreview(profile, body.confirmationId, body.secondApproval === true);
    return Response.json(result, { headers: noStoreHeaders() });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
