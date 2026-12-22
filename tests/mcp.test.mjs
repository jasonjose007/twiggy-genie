import assert from "node:assert/strict";
import { test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

test("authenticated MCP discovers the tool catalog and runs a safe search", {
  skip: !process.env.MCP_TEST_TOKEN && "Set MCP_TEST_TOKEN to a valid Twiggy Genie bearer token",
}, async () => {
  const baseUrl = process.env.API_BASE_URL ?? "http://127.0.0.1:3000";
  const client = new Client(
    { name: "twiggy-genie-mcp-test", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", baseUrl), {
    authProvider: { token: async () => process.env.MCP_TEST_TOKEN },
  });

  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map(tool => tool.name).sort(),
      ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"].sort(),
    );
    const result = await client.callTool({
      name: "search_restaurants",
      arguments: { query: "Mysore Masala Dosa", limit: 3 },
    });
    assert.notEqual(result.isError, true);
    const text = result.content.find(block => block.type === "text")?.text;
    assert.equal(typeof text, "string");
    const payload = JSON.parse(text);
    assert.ok(Array.isArray(payload.matches));
    assert.ok(payload.matches.every(match => !("description" in match)));
  } finally {
    await client.close();
  }
});
