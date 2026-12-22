import { loginUser, setSessionCookie } from "@/lib/auth";
import { assertAllowedKeys, isSameOriginRequest, noStoreHeaders, readJsonObject, requestErrorResponse } from "@/lib/http";
import { allowLogin } from "@/lib/rate-limit";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, ["email", "password"]);
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      return Response.json({ error: "Email and password are required" }, { status: 400 });
    }
    if (!await allowLogin(request, body.email)) {
      return Response.json({ error: "Too many login attempts" }, { status: 429 });
    }

    const result = await loginUser(body.email, body.password);
    if (!result) {
      return Response.json({ error: "Invalid email or password" }, { status: 401 });
    }
    return Response.json(
      { user: result.user },
      { headers: noStoreHeaders({ "Set-Cookie": setSessionCookie(result.token, result.expiresAt) }) },
    );
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
