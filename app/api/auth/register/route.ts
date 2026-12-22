import { isUniqueConstraintError, registerUser, setSessionCookie } from "@/lib/auth";
import { assertAllowedKeys, isSameOriginRequest, noStoreHeaders, readJsonObject, requestErrorResponse } from "@/lib/http";
import { validateProfileInput } from "@/lib/profile";
import { allowRegistration } from "@/lib/rate-limit";

const PROFILE_FIELDS = ["city", "diet", "allergens", "budget", "address", "latitude", "longitude"];

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, ["email", "password", ...PROFILE_FIELDS]);
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      return Response.json({ error: "Email and password are required" }, { status: 400 });
    }
    if (!await allowRegistration(request)) {
      return Response.json({ error: "Too many registration attempts" }, { status: 429 });
    }

    const profile = validateProfileInput(body);
    const result = await registerUser(body.email, body.password, profile);
    return Response.json(
      { user: result.user },
      {
        status: 201,
        headers: noStoreHeaders({ "Set-Cookie": setSessionCookie(result.token, result.expiresAt) }),
      },
    );
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    if (isUniqueConstraintError(error)) {
      return Response.json({ error: "An account with that email already exists" }, { status: 409 });
    }
    throw error;
  }
}
