import { authenticateRequest } from "@/lib/auth";
import { getChatHistory, processChatMessage } from "@/lib/agent";
import { assertAllowedKeys, InputError, isSameOriginRequest, noStoreHeaders, readJsonObject, requestErrorResponse } from "@/lib/http";

export async function GET(request: Request) {
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });
  return Response.json({ messages: await getChatHistory(profile.id), mode: "deterministic", modelAvailable: Boolean(process.env.GROQ_API_KEY) }, {
    headers: noStoreHeaders(),
  });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await readJsonObject(request, 4096);
    assertAllowedKeys(body, ["message", "allowModel"]);
    if (body.allowModel !== undefined && typeof body.allowModel !== "boolean") {
      throw new InputError("allowModel must be a boolean");
    }
    if (typeof body.message !== "string") {
      throw new InputError("message must be a string");
    }
    return Response.json(await processChatMessage(profile, body.message, body.allowModel as boolean | undefined), {
      headers: noStoreHeaders(),
    });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
