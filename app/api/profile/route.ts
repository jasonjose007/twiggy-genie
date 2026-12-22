import { authenticateRequest } from "@/lib/auth";
import { assertAllowedKeys, isSameOriginRequest, noStoreHeaders, readJsonObject, requestErrorResponse } from "@/lib/http";
import { getUserProfile, updateUserProfile, validateProfileInput } from "@/lib/profile";

const PROFILE_FIELDS = ["city", "diet", "allergens", "budget", "address", "latitude", "longitude"];

export async function GET(request: Request) {
  const user = await authenticateRequest(request);
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });
  return Response.json({ user }, { headers: noStoreHeaders() });
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const user = await authenticateRequest(request);
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, PROFILE_FIELDS);
    const current = await getUserProfile(user.id);
    if (!current) return Response.json({ error: "Profile not found" }, { status: 404 });

    const profile = validateProfileInput({ ...current, ...body });
    const updated = await updateUserProfile(user.id, profile);
    return Response.json({ user: updated }, { headers: noStoreHeaders() });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
