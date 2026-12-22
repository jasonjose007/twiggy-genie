import "server-only";
import { randomUUID } from "node:crypto";
import { cartTotal } from "./cart";
import { getCart } from "./cart-service";
import { getDishForRestaurant, getOrderableDish, getRestaurantById } from "./catalog-data.ts";
import { db } from "./db";
import { HttpError } from "./http";
import type { UserProfile } from "./profile-validation.ts";

const PREVIEW_TTL_MS = 10 * 60 * 1000;
const SECOND_CONFIRMATION_THRESHOLD = 2000;

type PreviewLine = {
  dishId: string;
  restaurantId: string;
  name: string;
  quantity: number;
  price: number;
  prepMinutes: number;
  distanceKm: number | null;
  etaMinutes: number | null;
};

type ProfileSnapshot = Pick<
  UserProfile,
  "city" | "diet" | "allergens" | "budget" | "address" | "latitude" | "longitude"
>;

type PreviewSnapshot = {
  profile: ProfileSnapshot;
  items: PreviewLine[];
};

type PreviewRecord = {
  id: string;
  cart_version: number | string;
  snapshot: unknown;
  total: number;
  expires_at: Date | string;
  approved_at: Date | string | null;
  second_approved_at: Date | string | null;
  used_at: Date | string | null;
};

function snapshotProfile(profile: UserProfile): ProfileSnapshot {
  return {
    city: profile.city,
    diet: profile.diet,
    allergens: [...profile.allergens],
    budget: profile.budget,
    address: profile.address,
    latitude: profile.latitude,
    longitude: profile.longitude,
  };
}

function profileMatchesSnapshot(profile: UserProfile, snapshot: ProfileSnapshot): boolean {
  return snapshot.city === profile.city
    && snapshot.diet === profile.diet
    && snapshot.budget === profile.budget
    && snapshot.address === profile.address
    && snapshot.latitude === profile.latitude
    && snapshot.longitude === profile.longitude
    && snapshot.allergens.length === profile.allergens.length
    && snapshot.allergens.every((allergen, index) => allergen === profile.allergens[index]);
}

function decodeSnapshot(value: unknown): PreviewSnapshot {
  const parsed = typeof value === "string" ? JSON.parse(value) as unknown : value;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Stored order preview snapshot is invalid");
  }
  const snapshot = parsed as Partial<PreviewSnapshot>;
  if (typeof snapshot.profile !== "object" || snapshot.profile === null
    || !Array.isArray(snapshot.items)) {
    throw new Error("Stored order preview snapshot is incomplete");
  }
  return snapshot as PreviewSnapshot;
}

function validateSnapshot(profile: UserProfile, snapshot: PreviewSnapshot): void {
  if (!profileMatchesSnapshot(profile, snapshot.profile)) {
    throw new HttpError("Profile changed after this preview was created", 409);
  }

  for (const line of snapshot.items) {
    const dish = getDishForRestaurant(line.dishId, line.restaurantId);
    const restaurant = getRestaurantById(line.restaurantId);
    if (!dish || !restaurant || !getOrderableDish(line.dishId, line.restaurantId, profile)) {
      throw new HttpError("An item is no longer available for this profile", 409);
    }
    if (dish.name !== line.name || dish.price !== line.price
      || dish.prep_minutes !== line.prepMinutes) {
      throw new HttpError("Catalog changed after this preview was created", 409);
    }
  }
}

function makePreviewResponse(
  confirmationId: string,
  expiresAt: Date,
  total: number,
  profile: UserProfile,
  snapshot: PreviewSnapshot,
) {
  const grouped = new Map<string, PreviewLine[]>();
  for (const line of snapshot.items) {
    const group = grouped.get(line.restaurantId) ?? [];
    group.push(line);
    grouped.set(line.restaurantId, group);
  }

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    total,
    budget: profile.budget,
    requiresSecondConfirmation: total > SECOND_CONFIRMATION_THRESHOLD,
    restaurants: [...grouped.entries()].map(([restaurantId, items]) => {
      const restaurant = getRestaurantById(restaurantId);
      if (!restaurant) throw new Error(`Unknown restaurant in preview: ${restaurantId}`);
      const etaValues = items.flatMap(item => item.etaMinutes === null ? [] : [item.etaMinutes]);
      return {
        restaurantId,
        restaurant: restaurant.name,
        cuisine: restaurant.cuisine,
        etaMinutes: etaValues.length ? Math.max(...etaValues) : null,
        subtotal: cartTotal(items),
        items,
      };
    }),
    warnings: [
      "This is a simulated order; no restaurant or delivery service is contacted.",
      ...(profile.latitude === null
        ? ["ETA uses the dataset restaurant-coordinate city-centre estimate."]
        : []),
      ...(total > SECOND_CONFIRMATION_THRESHOLD
        ? ["A separate second confirmation is required because the total exceeds Rs 2,000."]
        : []),
    ],
  };
}

export async function createOrderPreview(profile: UserProfile) {
  const cart = await getCart(profile);
  if (cart.items.length === 0) throw new HttpError("Cart is empty", 409);
  if (cart.items.some(item => !item.available)) {
    throw new HttpError("Remove unavailable cart items before previewing", 409);
  }

  const snapshot: PreviewSnapshot = {
    profile: snapshotProfile(profile),
    items: cart.items.map(item => ({
      dishId: item.dishId,
      restaurantId: item.restaurantId,
      name: item.name,
      quantity: item.quantity,
      price: item.price,
      prepMinutes: item.prepMinutes,
      distanceKm: item.distanceKm,
      etaMinutes: item.etaMinutes,
    })),
  };
  const total = cartTotal(snapshot.items);
  if (total > profile.budget) {
    throw new HttpError("Cart total exceeds the saved profile budget", 409);
  }

  const confirmationId = randomUUID();
  const expiresAt = new Date(Date.now() + PREVIEW_TTL_MS);
  await db`
    INSERT INTO order_previews (id, user_id, cart_version, snapshot, total, expires_at)
    VALUES (
      ${confirmationId}, ${profile.id}, ${cart.version},
      ${JSON.stringify(snapshot)}::jsonb, ${total}, ${expiresAt}
    )
  `;
  return makePreviewResponse(confirmationId, expiresAt, total, profile, snapshot);
}

async function loadValidPreview(
  profile: UserProfile,
  confirmationId: string,
): Promise<{ record: PreviewRecord; snapshot: PreviewSnapshot }> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(confirmationId)) {
    throw new HttpError("Invalid confirmation ID", 400);
  }
  const rows = await db`
    SELECT id, cart_version, snapshot, total, expires_at, approved_at, second_approved_at, used_at
    FROM order_previews WHERE id = ${confirmationId} AND user_id = ${profile.id}
  ` as PreviewRecord[];
  const record = rows[0];
  if (!record) throw new HttpError("Order preview not found", 404);
  if (record.used_at) throw new HttpError("Order preview has already been used", 409);
  if (new Date(record.expires_at).getTime() <= Date.now()) {
    throw new HttpError("Order preview has expired", 409);
  }

  const snapshot = decodeSnapshot(record.snapshot);
  validateSnapshot(profile, snapshot);
  const cart = await getCart(profile);
  if (cart.version !== Number(record.cart_version)) {
    throw new HttpError("Cart changed after this preview was created", 409);
  }
  if (cart.items.length !== snapshot.items.length
    || snapshot.items.some(line => {
      const current = cart.items.find(item => item.dishId === line.dishId);
      return !current || current.restaurantId !== line.restaurantId
        || current.quantity !== line.quantity || current.price !== line.price || !current.available;
    })) {
    throw new HttpError("Cart no longer matches this preview", 409);
  }

  const total = cartTotal(snapshot.items);
  if (total !== Number(record.total) || total > profile.budget) {
    throw new HttpError("Preview total no longer matches the current cart or budget", 409);
  }
  return { record, snapshot };
}

export async function confirmOrderPreview(
  profile: UserProfile,
  confirmationId: string,
  secondApproval: boolean,
) {
  const { record } = await loadValidPreview(profile, confirmationId);
  const requiresSecond = Number(record.total) > SECOND_CONFIRMATION_THRESHOLD;

  if (secondApproval && !requiresSecond) {
    throw new HttpError("A second confirmation is not required for this order", 400);
  }
  if (secondApproval && !record.approved_at) {
    throw new HttpError("Approve the order preview before the second confirmation", 409);
  }
  if (!secondApproval && record.approved_at) {
    return {
      confirmationId,
      approved: true,
      requiresSecondConfirmation: requiresSecond,
      secondApproved: Boolean(record.second_approved_at),
      readyToPlace: !requiresSecond || Boolean(record.second_approved_at),
    };
  }

  const rows = secondApproval
    ? await db`
      UPDATE order_previews preview
      SET second_approved_at = now()
      FROM cart_revisions revision
      WHERE preview.id = ${confirmationId} AND preview.user_id = ${profile.id}
        AND revision.user_id = preview.user_id AND revision.version = preview.cart_version
        AND preview.expires_at > now() AND preview.used_at IS NULL
        AND preview.approved_at IS NOT NULL AND preview.second_approved_at IS NULL
      RETURNING preview.id
    `
    : await db`
      UPDATE order_previews preview
      SET approved_at = now()
      FROM cart_revisions revision
      WHERE preview.id = ${confirmationId} AND preview.user_id = ${profile.id}
        AND revision.user_id = preview.user_id AND revision.version = preview.cart_version
        AND preview.expires_at > now() AND preview.used_at IS NULL
        AND preview.approved_at IS NULL
      RETURNING preview.id
    `;
  if (rows.length === 0) throw new HttpError("Preview is stale or already confirmed", 409);

  return {
    confirmationId,
    approved: true,
    requiresSecondConfirmation: requiresSecond,
    secondApproved: secondApproval,
    readyToPlace: !requiresSecond || secondApproval,
  };
}

export async function placeSimulatedOrder(profile: UserProfile, confirmationId: string) {
  const { record, snapshot } = await loadValidPreview(profile, confirmationId);
  const requiresSecond = Number(record.total) > SECOND_CONFIRMATION_THRESHOLD;
  if (!record.approved_at || (requiresSecond && !record.second_approved_at)) {
    throw new HttpError("Explicit confirmation is required before placing this order", 409);
  }

  const subordersByRestaurant = new Map<string, { id: string; etaMinutes: number }>();
  for (const line of snapshot.items) {
    const current = subordersByRestaurant.get(line.restaurantId);
    subordersByRestaurant.set(line.restaurantId, {
      id: current?.id ?? randomUUID(),
      etaMinutes: Math.max(current?.etaMinutes ?? 0, line.etaMinutes ?? line.prepMinutes),
    });
  }
  const suborders = [...subordersByRestaurant.entries()].map(([restaurantId, value]) => ({
    id: value.id,
    restaurantId,
    etaMinutes: value.etaMinutes,
  }));
  const items = snapshot.items.map(line => {
    const suborder = subordersByRestaurant.get(line.restaurantId);
    if (!suborder) throw new Error(`Missing suborder for restaurant ${line.restaurantId}`);
    return {
      id: randomUUID(),
      suborderId: suborder.id,
      dishId: line.dishId,
      name: line.name,
      price: line.price,
      quantity: line.quantity,
    };
  });
  const orderId = randomUUID();

  const rows = await db`
    WITH locked_profile AS MATERIALIZED (
      SELECT user_id, city, diet, allergens, budget, address, latitude, longitude
      FROM profiles WHERE user_id = ${profile.id} FOR UPDATE
    ), locked_revision AS MATERIALIZED (
      SELECT user_id, version FROM cart_revisions
      WHERE user_id = ${profile.id} FOR UPDATE
    ), claimed AS (
      UPDATE order_previews preview
      SET used_at = now()
      FROM locked_profile current_profile, locked_revision revision
      WHERE preview.id = ${confirmationId} AND preview.user_id = ${profile.id}
        AND preview.used_at IS NULL AND preview.expires_at > now()
        AND preview.approved_at IS NOT NULL
        AND (preview.total <= ${SECOND_CONFIRMATION_THRESHOLD} OR preview.second_approved_at IS NOT NULL)
        AND preview.cart_version = revision.version
        AND current_profile.city = ${profile.city}
        AND current_profile.diet = ${profile.diet}
        AND current_profile.allergens = ${profile.allergens}
        AND current_profile.budget = ${profile.budget}
        AND current_profile.address IS NOT DISTINCT FROM ${profile.address}
        AND current_profile.latitude IS NOT DISTINCT FROM ${profile.latitude}
        AND current_profile.longitude IS NOT DISTINCT FROM ${profile.longitude}
        AND preview.total = ${record.total}
        AND preview.snapshot = ${JSON.stringify(snapshot)}::jsonb
      RETURNING preview.id, preview.user_id, preview.total
    ), created_order AS (
      INSERT INTO orders (id, user_id, preview_id, total, status)
      SELECT ${orderId}, user_id, id, total, 'PLACED' FROM claimed
      RETURNING id
    ), suborder_data AS (
      SELECT value AS item FROM jsonb_array_elements(${JSON.stringify(suborders)}::jsonb)
    ), created_suborders AS (
      INSERT INTO restaurant_suborders (id, order_id, restaurant_id, status, eta_minutes)
      SELECT (data.item->>'id')::uuid, created_order.id,
             data.item->>'restaurantId', 'PLACED', (data.item->>'etaMinutes')::integer
      FROM created_order CROSS JOIN suborder_data data
      RETURNING id
    ), item_data AS (
      SELECT value AS item FROM jsonb_array_elements(${JSON.stringify(items)}::jsonb)
    ), created_items AS (
      INSERT INTO order_items (id, suborder_id, dish_id, dish_name, unit_price, quantity)
      SELECT (data.item->>'id')::uuid, (data.item->>'suborderId')::uuid,
             data.item->>'dishId', data.item->>'name',
             (data.item->>'price')::integer, (data.item->>'quantity')::integer
      FROM item_data data
      WHERE EXISTS (SELECT 1 FROM created_suborders)
      RETURNING id
    ), cleared_cart AS (
      DELETE FROM cart_items item
      USING claimed
      WHERE item.user_id = claimed.user_id
      RETURNING item.user_id
    ), bumped_revision AS (
      UPDATE cart_revisions revision
      SET version = revision.version + 1, updated_at = now()
      FROM claimed
      WHERE revision.user_id = claimed.user_id
      RETURNING revision.version
    )
    SELECT created_order.id FROM created_order
    WHERE EXISTS (SELECT 1 FROM created_items)
      AND EXISTS (SELECT 1 FROM cleared_cart)
      AND EXISTS (SELECT 1 FROM bumped_revision)
  `;
  if (rows.length === 0) {
    throw new HttpError("Order preview is stale, expired, used, or no longer approved", 409);
  }

  return {
    orderId,
    status: "PLACED" as const,
    total: Number(record.total),
    restaurants: suborders,
    simulated: true,
  };
}
