import "server-only";
import { cartTotal, groupByRestaurant, type CartItem } from "./cart";
import {
  estimateDeliveryEta,
  type Coordinates,
  type Dish,
  type Restaurant,
} from "./catalog.ts";
import {
  getCityCenter,
  getDishById,
  getDishForRestaurant,
  getOrderableDish,
  getRestaurantById,
} from "./catalog-data.ts";
import { db } from "./db";
import { HttpError } from "./http";
import type { UserProfile } from "./profile-validation.ts";

export type CartLine = CartItem & {
  name: string;
  restaurantName: string;
  cuisine: string;
  prepMinutes: number;
  distanceKm: number | null;
  etaMinutes: number | null;
  available: boolean;
};

export type CartView = {
  version: number;
  items: CartLine[];
  groups: Record<string, CartLine[]>;
  total: number;
};

type CartRow = {
  version: number | string;
  dish_id: string | null;
  restaurant_id: string | null;
  quantity: number | null;
};

function assertQuantity(quantity: unknown): asserts quantity is number {
  if (!Number.isSafeInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 100) {
    throw new HttpError("quantity must be a whole number from 1 to 100", 400);
  }
}

function profileLocation(profile: UserProfile): Coordinates | undefined {
  if (profile.latitude !== null && profile.longitude !== null) {
    return { lat: profile.latitude, lng: profile.longitude };
  }
  return getCityCenter(profile.city);
}

export async function getCart(profile: UserProfile): Promise<CartView> {
  const rows = await db`
    SELECT revision.version, item.dish_id, item.restaurant_id, item.quantity
    FROM cart_revisions revision
    LEFT JOIN cart_items item ON item.user_id = revision.user_id
    WHERE revision.user_id = ${profile.id}
    ORDER BY item.restaurant_id, item.dish_id
  ` as CartRow[];
  if (rows.length === 0) throw new Error("Cart revision is missing for authenticated user");

  const origin = profileLocation(profile);
  const items = rows.flatMap(row => {
    if (row.dish_id === null || row.restaurant_id === null || row.quantity === null) return [];
    const dish = getDishForRestaurant(row.dish_id, row.restaurant_id);
    const restaurant = getRestaurantById(row.restaurant_id);
    if (!dish || !restaurant) {
      throw new Error(`Cart contains an unknown catalog reference: ${row.dish_id}`);
    }

    return [makeCartLine(dish, restaurant, row.quantity, profile, origin)];
  });
  return {
    version: Number(rows[0].version),
    items,
    groups: groupByRestaurant(items),
    total: cartTotal(items),
  };
}

function makeCartLine(
  dish: Dish,
  restaurant: Restaurant,
  quantity: number,
  profile: UserProfile,
  origin: Coordinates | undefined,
): CartLine {
  const estimate = origin
    ? estimateDeliveryEta(dish.prep_minutes, origin, { lat: restaurant.lat, lng: restaurant.lng })
    : undefined;
  return {
    dishId: dish.id,
    restaurantId: restaurant.id,
    quantity,
    price: dish.price,
    name: dish.name,
    restaurantName: restaurant.name,
    cuisine: restaurant.cuisine,
    prepMinutes: dish.prep_minutes,
    distanceKm: estimate?.distanceKm ?? null,
    etaMinutes: estimate?.etaMinutes ?? null,
    available: getOrderableDish(dish.id, restaurant.id, profile) !== undefined,
  };
}

export async function addCartItem(
  profile: UserProfile,
  dishId: string,
  quantity: number,
): Promise<void> {
  assertQuantity(quantity);
  const dish = getDishById(dishId);
  if (!dish) throw new HttpError("Unknown dish ID", 400);
  if (!getOrderableDish(dish.id, dish.restaurant_id, profile)) {
    throw new HttpError("Dish is unavailable for this profile or restaurant", 409);
  }

  const rows = await db`
    WITH locked_revision AS MATERIALIZED (
      SELECT user_id FROM cart_revisions WHERE user_id = ${profile.id} FOR UPDATE
    ), changed AS (
      INSERT INTO cart_items (user_id, dish_id, restaurant_id, quantity)
      SELECT user_id, ${dish.id}, ${dish.restaurant_id}, ${quantity}
      FROM locked_revision
      ON CONFLICT (user_id, dish_id) DO UPDATE
        SET restaurant_id = EXCLUDED.restaurant_id,
            quantity = cart_items.quantity + EXCLUDED.quantity,
            updated_at = now()
        WHERE cart_items.quantity + EXCLUDED.quantity <= 100
      RETURNING user_id
    ), bumped AS (
      UPDATE cart_revisions revision
      SET version = revision.version + 1, updated_at = now()
      FROM changed
      WHERE revision.user_id = changed.user_id
      RETURNING revision.version
    )
    SELECT version FROM bumped
  `;
  if (rows.length === 0) throw new HttpError("Cart item quantity cannot exceed 100", 409);
}

export async function setCartItemQuantity(
  profile: UserProfile,
  dishId: string,
  quantity: number,
): Promise<void> {
  assertQuantity(quantity);
  const dish = getDishById(dishId);
  if (!dish) throw new HttpError("Unknown dish ID", 400);
  if (!getOrderableDish(dish.id, dish.restaurant_id, profile)) {
    throw new HttpError("Dish is unavailable for this profile or restaurant", 409);
  }

  const rows = await db`
    WITH locked_revision AS MATERIALIZED (
      SELECT user_id FROM cart_revisions WHERE user_id = ${profile.id} FOR UPDATE
    ), changed AS (
      UPDATE cart_items item
      SET quantity = ${quantity}, restaurant_id = ${dish.restaurant_id}, updated_at = now()
      FROM locked_revision
      WHERE item.user_id = locked_revision.user_id
        AND item.user_id = ${profile.id} AND item.dish_id = ${dish.id}
      RETURNING item.user_id
    ), bumped AS (
      UPDATE cart_revisions revision
      SET version = revision.version + 1, updated_at = now()
      FROM changed
      WHERE revision.user_id = changed.user_id
      RETURNING revision.version
    )
    SELECT version FROM bumped
  `;
  if (rows.length === 0) throw new HttpError("Cart item not found", 404);
}

export async function removeCartItem(profile: UserProfile, dishId: string): Promise<void> {
  const rows = await db`
    WITH locked_revision AS MATERIALIZED (
      SELECT user_id FROM cart_revisions WHERE user_id = ${profile.id} FOR UPDATE
    ), removed AS (
      DELETE FROM cart_items item
      USING locked_revision
      WHERE item.user_id = locked_revision.user_id
        AND item.user_id = ${profile.id} AND item.dish_id = ${dishId}
      RETURNING item.user_id
    ), bumped AS (
      UPDATE cart_revisions revision
      SET version = revision.version + 1, updated_at = now()
      FROM removed
      WHERE revision.user_id = removed.user_id
      RETURNING revision.version
    )
    SELECT version FROM bumped
  `;
  if (rows.length === 0) throw new HttpError("Cart item not found", 404);
}
