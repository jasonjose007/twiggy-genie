import { authenticateRequest } from "@/lib/auth";
import { addCartItem, getCart, removeCartItem, setCartItemQuantity } from "@/lib/cart-service";
import { assertAllowedKeys, isSameOriginRequest, noStoreHeaders, readJsonObject, requestErrorResponse } from "@/lib/http";

export async function GET(request: Request) {
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });
  return Response.json(await getCart(profile), { headers: noStoreHeaders() });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, ["dishId", "quantity"]);
    if (typeof body.dishId !== "string" || typeof body.quantity !== "number") {
      return Response.json({ error: "dishId and numeric quantity are required" }, { status: 400 });
    }
    await addCartItem(profile, body.dishId, body.quantity);
    return Response.json(await getCart(profile), { headers: noStoreHeaders() });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, ["dishId", "quantity"]);
    if (typeof body.dishId !== "string" || typeof body.quantity !== "number") {
      return Response.json({ error: "dishId and numeric quantity are required" }, { status: 400 });
    }
    await setCartItemQuantity(profile, body.dishId, body.quantity);
    return Response.json(await getCart(profile), { headers: noStoreHeaders() });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const profile = await authenticateRequest(request);
  if (!profile) return Response.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await readJsonObject(request);
    assertAllowedKeys(body, ["dishId"]);
    if (typeof body.dishId !== "string") {
      return Response.json({ error: "dishId is required" }, { status: 400 });
    }
    await removeCartItem(profile, body.dishId);
    return Response.json(await getCart(profile), { headers: noStoreHeaders() });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
