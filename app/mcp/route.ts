import { createMcpHandler } from "@modelcontextprotocol/server";
import { authenticateRequest } from "@/lib/auth";
import { getUserProfile } from "@/lib/profile";
import { createMcpServer } from "@/lib/mcp-tools";

const handler = createMcpHandler(async ({ authInfo }) => {
  const userId = authInfo?.clientId;
  if (!userId) throw new Error("Authenticated MCP user is missing");
  const profile = await getUserProfile(userId);
  if (!profile) throw new Error("Authenticated MCP profile is missing");
  return createMcpServer(profile);
}, {
  legacy: "stateless",
  maxRequestBodySize: 64 * 1024,
});

function corsResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID");
  headers.set("Access-Control-Expose-Headers", "MCP-Session-Id");
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function serve(request: Request): Promise<Response> {
  const authorization = request.headers.get("authorization") ?? "";
  if (!/^Bearer [A-Za-z0-9_-]+$/i.test(authorization)) {
    return corsResponse(Response.json(
      { error: "A valid bearer token is required" },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="twiggy-genie"' } },
    ));
  }

  const profile = await authenticateRequest(request);
  if (!profile) {
    return corsResponse(Response.json(
      { error: "Bearer token is invalid or expired" },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="twiggy-genie"' } },
    ));
  }

  const token = authorization.replace(/^Bearer /i, "");
  const response = await handler.fetch(request, {
    authInfo: { token, clientId: profile.id, scopes: ["twiggy:order"] },
  });
  return corsResponse(response);
}

export async function GET(request: Request) {
  return serve(request);
}

export async function POST(request: Request) {
  return serve(request);
}

export async function DELETE(request: Request) {
  return serve(request);
}

export async function OPTIONS() {
  return corsResponse(new Response(null, { status: 204 }));
}
