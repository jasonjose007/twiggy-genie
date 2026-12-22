import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { neon } from "@neondatabase/serverless";

const apiBase = process.env.API_BASE_URL ?? "http://127.0.0.1:3000";
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for API smoke tests");
const sql = neon(process.env.DATABASE_URL);
const restaurants = JSON.parse(readFileSync("data/twiggy_genie_v1/restaurants.json", "utf8"));
const dishes = JSON.parse(readFileSync("data/twiggy_genie_v1/dishes.json", "utf8"));
const smokeIp = `smoke-${randomUUID()}`;
const tokens = [];
const accountIds = new Set();
const mcpClients = [];

async function request(path, { token, cookie, method = "GET", body, origin } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = cookie;
  headers["x-real-ip"] = smokeIp;
  if (body !== undefined) headers["content-type"] = "application/json";
  if (origin) headers.origin = origin;
  return fetch(`${apiBase}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function expectJson(response, expectedStatus, label) {
  const text = await response.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    assert.fail(`${label} returned a non-JSON response (HTTP ${response.status})`);
  }
  const reason = typeof result?.error === "string" ? `: ${result.error}` : "";
  assert.equal(response.status, expectedStatus, `${label}${reason}`);
  return result;
}

async function createEvaluationToken({
  city = "Bengaluru",
  diet = "veg",
  allergens = [],
  budget = 10000,
} = {}) {
  const response = await request("/api/eval/token", {
    method: "POST",
    body: { city, diet, allergens, budget },
  });
  const result = await expectJson(response, 200, "evaluation token creation");
  assert.equal(typeof result.token, "string", "evaluation token is returned");
  tokens.push(result.token);
  return result.token;
}

try {
  assert.equal((await request("/api/cart")).status, 401, "unauthenticated cart access");

  const owner = await createEvaluationToken();
  const other = await createEvaluationToken();
  const ownerProfile = await expectJson(await request("/api/profile", { token: owner }), 200, "owner profile");
  const otherProfile = await expectJson(await request("/api/profile", { token: other }), 200, "other profile");
  accountIds.add(ownerProfile.user.id);
  accountIds.add(otherProfile.user.id);
  assert.notEqual(ownerProfile.user.id, otherProfile.user.id, "evaluation users are independent");

  const cart = await expectJson(await request("/api/cart", {
    token: owner,
    method: "POST",
    body: { dishId: "D0001", quantity: 2 },
  }), 200, "add catalog dish");
  assert.equal(cart.total, 686, "unit price is looked up from the catalog");
  assert.equal(cart.items[0].price, 343, "cart price is authoritative");
  assert.equal((await expectJson(await request("/api/cart", { token: other }), 200, "other cart")).items.length, 0);
  assert.equal((await request("/api/cart", {
    token: other,
    method: "POST",
    body: { dishId: "D0001", quantity: 1, price: 1 },
  })).status, 400, "caller-supplied price is rejected");
  assert.equal((await request("/api/cart", {
    token: other,
    method: "POST",
    body: { dishId: "D0001", quantity: 1 },
    origin: "https://attacker.invalid",
  })).status, 403, "cross-origin mutation is rejected");
  assert.equal((await request("/mcp", { method: "POST", body: {} })).status, 401, "MCP requires bearer authentication");

  const mcpClient = new Client(
    { name: "twiggy-genie-smoke", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  mcpClients.push(mcpClient);
  const mcpTransport = new StreamableHTTPClientTransport(new URL(`${apiBase}/mcp`), {
    authProvider: { token: async () => other },
  });
  await mcpClient.connect(mcpTransport);
  const listedTools = await mcpClient.listTools();
  assert.deepEqual(
    listedTools.tools.map(tool => tool.name).sort(),
    ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"].sort(),
    "official MCP client discovers the required tools",
  );
  const menu = toolJson(await mcpClient.callTool({
    name: "get_menu",
    arguments: { restaurantId: "R001" },
  }), "MCP menu call");
  assert.ok(menu.dishes.some(dish => dish.dishId === "D0001"), "MCP menu applies the saved profile");
  assert.equal("description" in menu.restaurant, false, "restaurant descriptions are not exposed");
  const search = toolJson(await mcpClient.callTool({
    name: "search_restaurants",
    arguments: { query: "Mysore Masala Dosa", limit: 3 },
  }), "MCP catalog search");
  assert.ok(search.matches.some(item => item.dishId === "D0001"));
  const invalidToolArgs = await mcpClient.callTool({
    name: "add_to_cart",
    arguments: { dishId: "D0001", quantity: 1, price: 1 },
  });
  assert.equal(invalidToolArgs.isError, true, "strict MCP schema rejects extra pricing arguments");
  await toolJson(await mcpClient.callTool({
    name: "add_to_cart",
    arguments: { dishId: "D0001", quantity: 1 },
  }), "MCP add-to-cart");
  const mcpPreview = toolJson(await mcpClient.callTool({
    name: "preview_order",
    arguments: {},
  }), "MCP preview");
  const prematurePlacement = await mcpClient.callTool({
    name: "place_order",
    arguments: { confirmationId: mcpPreview.confirmationId },
  });
  assert.equal(prematurePlacement.isError, true, "MCP cannot bypass explicit confirmation");
  await expectJson(await request("/api/order/confirm", {
    token: other,
    method: "POST",
    body: { confirmationId: mcpPreview.confirmationId },
  }), 200, "separate user confirmation for MCP preview");
  const mcpOrder = toolJson(await mcpClient.callTool({
    name: "place_order",
    arguments: { confirmationId: mcpPreview.confirmationId },
  }), "MCP simulated placement");
  assert.equal(mcpOrder.simulated, true);
  const trackedByMcp = toolJson(await mcpClient.callTool({
    name: "track_order",
    arguments: { orderId: mcpOrder.orderId },
  }), "MCP order tracking");
  assert.equal(trackedByMcp.suborders[0].items[0].price, 343);
  const chatSearch = await expectJson(await request("/api/chat", {
    token: other,
    method: "POST",
    body: { message: "Mysore Masala Dosa", allowModel: false },
  }), 200, "deterministic chat search");
  assert.equal(chatSearch.mode, "deterministic");
  assert.deepEqual(chatSearch.toolCalls, ["search_restaurants"]);
  const chatAdded = await expectJson(await request("/api/chat", {
    token: other,
    method: "POST",
    body: { message: "add first result" },
  }), 200, "multi-turn chat add");
  assert.deepEqual(chatAdded.toolCalls, ["add_to_cart"]);
  const chatPreview = await expectJson(await request("/api/chat", {
    token: other,
    method: "POST",
    body: { message: "preview" },
  }), 200, "chat order preview");
  assert.equal(chatPreview.data.total, chatAdded.data.total);
  const chatYes = await expectJson(await request("/api/chat", {
    token: other,
    method: "POST",
    body: { message: "yes" },
  }), 200, "chat text cannot approve");
  assert.deepEqual(chatYes.toolCalls, []);
  const chatPreviewState = await sql`
    SELECT approved_at, used_at FROM order_previews
    WHERE id = ${chatPreview.data.confirmationId}
  `;
  assert.equal(chatPreviewState[0].approved_at, null, "chat text is not stored as confirmation");
  assert.equal(chatPreviewState[0].used_at, null, "chat text does not place the order");

  const preview = await expectJson(await request("/api/order/preview", {
    token: owner,
    method: "POST",
    body: {},
  }), 201, "order preview");
  assert.equal(preview.total, 686);
  await expectJson(await request("/api/order/confirm", {
    token: owner,
    method: "POST",
    body: { confirmationId: preview.confirmationId },
  }), 200, "explicit approval");
  const order = await expectJson(await request("/api/order/place", {
    token: owner,
    method: "POST",
    body: { confirmationId: preview.confirmationId },
  }), 201, "simulated checkout");
  assert.equal(order.simulated, true, "no real restaurant is contacted");
  const ownedOrder = await expectJson(await request(`/api/order/${order.orderId}`, { token: owner }), 200, "owner order tracking");
  assert.equal(ownedOrder.suborders[0].items[0].price, 343, "order price is snapshotted");
  assert.equal((await request(`/api/order/${order.orderId}`, { token: other })).status, 404, "orders are owner-scoped");
  const cancelledOrder = await expectJson(await request(`/api/order/${order.orderId}`, {
    token: owner,
    method: "POST",
    origin: apiBase,
  }), 200, "early simulated cancellation");
  assert.equal(cancelledOrder.status, "CANCELLED", "early cancellation updates the simulated order");
  assert.equal((await request("/api/order/place", {
    token: owner,
    method: "POST",
    body: { confirmationId: preview.confirmationId },
  })).status, 409, "preview replay is rejected");
  assert.equal((await expectJson(await request("/api/cart", { token: owner }), 200, "cleared cart")).items.length, 0);

  const email = `integration-${randomUUID()}@example.invalid`;
  const password = "Correct-Horse-Battery-1";
  const registrationResponse = await request("/api/auth/register", {
    method: "POST",
    origin: apiBase,
    body: {
      email,
      password,
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      budget: 5000,
    },
  });
  const registered = await expectJson(registrationResponse, 201, "standard account registration");
  accountIds.add(registered.user.id);
  const registrationCookie = `twiggy_session=${cookieFromResponse(registrationResponse)}`;
  assert.equal((await request("/api/profile", { cookie: registrationCookie })).status, 200, "HttpOnly browser session authenticates");
  const changedProfile = await expectJson(await request("/api/profile", {
    cookie: registrationCookie,
    method: "PATCH",
    origin: apiBase,
    body: { city: "Chennai", diet: "jain", allergens: ["peanut"], budget: 800 },
  }), 200, "profile update");
  assert.equal(changedProfile.user.city, "Chennai");
  assert.equal((await request("/api/auth/logout", {
    cookie: registrationCookie,
    method: "POST",
    origin: apiBase,
  })).status, 200, "logout revokes the browser session");
  assert.equal((await request("/api/profile", { cookie: registrationCookie })).status, 401, "revoked cookie is rejected");
  assert.equal((await request("/api/auth/login", {
    method: "POST",
    origin: apiBase,
    body: { email, password: "Incorrect-Horse-Battery-2" },
  })).status, 401, "invalid password is rejected");
  const loginResponse = await request("/api/auth/login", {
    method: "POST",
    origin: apiBase,
    body: { email, password },
  });
  const loginBody = await expectJson(loginResponse, 200, "valid login");
  accountIds.add(loginBody.user.id);
  const loginCookie = `twiggy_session=${cookieFromResponse(loginResponse)}`;
  assert.equal((await request("/api/profile", { cookie: loginCookie })).status, 200, "login issues a valid session");
  await request("/api/auth/logout", { cookie: loginCookie, method: "POST", origin: apiBase });

  const highValueUser = await createEvaluationToken();
  await expectJson(await request("/api/cart", {
    token: highValueUser,
    method: "POST",
    body: { dishId: "D0001", quantity: 7 },
  }), 200, "high-value cart");
  const highPreview = await expectJson(await request("/api/order/preview", {
    token: highValueUser,
    method: "POST",
    body: {},
  }), 201, "high-value preview");
  assert.equal(highPreview.total, 2401);
  assert.equal(highPreview.requiresSecondConfirmation, true);
  assert.equal((await request("/api/order/confirm", {
    token: highValueUser,
    method: "POST",
    body: { confirmationId: highPreview.confirmationId, secondApproval: true },
  })).status, 409, "second approval cannot be recorded first");
  await expectJson(await request("/api/order/confirm", {
    token: highValueUser,
    method: "POST",
    body: { confirmationId: highPreview.confirmationId },
  }), 200, "first high-value approval");
  assert.equal((await request("/api/order/place", {
    token: highValueUser,
    method: "POST",
    body: { confirmationId: highPreview.confirmationId },
  })).status, 409, "high-value order needs both approvals");
  await expectJson(await request("/api/order/confirm", {
    token: highValueUser,
    method: "POST",
    body: { confirmationId: highPreview.confirmationId, secondApproval: true },
  }), 200, "second high-value approval");
  await expectJson(await request("/api/order/place", {
    token: highValueUser,
    method: "POST",
    body: { confirmationId: highPreview.confirmationId },
  }), 201, "high-value simulated checkout");

  const lowBudgetUser = await createEvaluationToken({ budget: 500 });
  await expectJson(await request("/api/cart", {
    token: lowBudgetUser,
    method: "POST",
    body: { dishId: "D0001", quantity: 2 },
  }), 200, "over-budget cart");
  assert.equal((await request("/api/order/preview", {
    token: lowBudgetUser,
    method: "POST",
    body: {},
  })).status, 409, "saved budget is enforced");

  const staleUser = await createEvaluationToken();
  await expectJson(await request("/api/cart", {
    token: staleUser,
    method: "POST",
    body: { dishId: "D0001", quantity: 1 },
  }), 200, "stale-preview cart");
  const stalePreview = await expectJson(await request("/api/order/preview", {
    token: staleUser,
    method: "POST",
    body: {},
  }), 201, "stale-preview creation");
  await expectJson(await request("/api/cart", {
    token: staleUser,
    method: "PATCH",
    body: { dishId: "D0001", quantity: 2 },
  }), 200, "cart revision update");
  assert.equal((await request("/api/order/confirm", {
    token: staleUser,
    method: "POST",
    body: { confirmationId: stalePreview.confirmationId },
  })).status, 409, "cart changes invalidate previews");

  const expiredUser = await createEvaluationToken();
  await expectJson(await request("/api/cart", {
    token: expiredUser,
    method: "POST",
    body: { dishId: "D0001", quantity: 1 },
  }), 200, "expired-preview cart");
  const expiredPreview = await expectJson(await request("/api/order/preview", {
    token: expiredUser,
    method: "POST",
    body: {},
  }), 201, "expired-preview creation");
  await sql`
    UPDATE order_previews SET expires_at = now() - interval '1 second'
    WHERE id = ${expiredPreview.confirmationId}
  `;
  assert.equal((await request("/api/order/confirm", {
    token: expiredUser,
    method: "POST",
    body: { confirmationId: expiredPreview.confirmationId },
  })).status, 409, "expired previews are rejected");

  const closedRestaurant = restaurants.find(restaurant => !restaurant.is_open);
  const closedDish = dishes.find(dish =>
    dish.restaurant_id === closedRestaurant.id && dish.veg_type === "veg");
  const closedUser = await createEvaluationToken({ city: closedRestaurant.city });
  assert.equal((await request("/api/cart", {
    token: closedUser,
    method: "POST",
    body: { dishId: closedDish.id, quantity: 1 },
  })).status, 409, "closed restaurants cannot receive cart items");

  const peanutDish = dishes.find(dish => dish.veg_type === "veg"
    && dish.allergens.includes("peanut")
    && restaurants.some(restaurant => restaurant.id === dish.restaurant_id && restaurant.is_open));
  const peanutRestaurant = restaurants.find(restaurant => restaurant.id === peanutDish.restaurant_id);
  const allergyUser = await createEvaluationToken({
    city: peanutRestaurant.city,
    allergens: ["peanut"],
  });
  assert.equal((await request("/api/cart", {
    token: allergyUser,
    method: "POST",
    body: { dishId: peanutDish.id, quantity: 1 },
  })).status, 409, "profile allergens are enforced on cart additions");

  console.log("API smoke checks passed: auth, isolation, trusted pricing, budget, approvals, replay, ownership, and simulated checkout.");
} finally {
  for (const client of mcpClients) await client.close();
  for (const token of tokens) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const owners = await sql`SELECT user_id FROM sessions WHERE token_hash = ${tokenHash}`;
    if (owners[0]) accountIds.add(owners[0].user_id);
  }
  for (const accountId of accountIds) {
    await sql`DELETE FROM users WHERE id = ${accountId}`;
  }
  console.log(`Removed ${accountIds.size} temporary synthetic accounts.`);
}

function cookieFromResponse(response) {
  const value = response.headers.get("set-cookie")?.match(/^twiggy_session=([^;]+)/)?.[1];
  assert.ok(value, "auth response sets a session cookie");
  return value;
}

function toolJson(result, label) {
  assert.notEqual(result.isError, true, label);
  const text = result.content.find(block => block.type === "text")?.text;
  assert.equal(typeof text, "string", `${label} returns text content`);
  return JSON.parse(text);
}
