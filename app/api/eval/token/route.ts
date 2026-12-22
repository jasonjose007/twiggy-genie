import { createEvaluationUser } from "@/lib/auth";
import { assertAllowedKeys, readJsonObject, requestErrorResponse } from "@/lib/http";
import { validateProfileInput } from "@/lib/profile";
import { allowEvaluationToken } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, ["diet", "allergens", "city", "budget"]);
    if (!await allowEvaluationToken(request)) {
      return Response.json({ error: "Evaluation token rate limit exceeded" }, { status: 429 });
    }

    const profile = validateProfileInput(body);
    const token = await createEvaluationUser(profile);
    return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
