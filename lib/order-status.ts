import "server-only";
import { getRestaurantById } from "./catalog-data.ts";
import { db } from "./db";
import { HttpError } from "./http";
import type { OrderStatus } from "./order-lifecycle";

type OrderRow = {
  order_id: string;
  status: OrderStatus;
  total: number;
  created_at: Date | string;
  updated_at: Date | string;
  suborder_id: string | null;
  restaurant_id: string | null;
  suborder_status: OrderStatus | null;
  eta_minutes: number | null;
  item_id: string | null;
  dish_id: string | null;
  dish_name: string | null;
  unit_price: number | null;
  quantity: number | null;
};

async function advanceOrderStatus(userId: string, orderId: string): Promise<void> {
  await db.transaction([
    db`
      UPDATE restaurant_suborders suborder
      SET status = CASE
        WHEN now() - suborder.created_at >= interval '120 seconds' THEN 'DELIVERED'
        WHEN now() - suborder.created_at >= interval '60 seconds' THEN 'OUT_FOR_DELIVERY'
        WHEN now() - suborder.created_at >= interval '30 seconds' THEN 'PREPARING'
        WHEN now() - suborder.created_at >= interval '15 seconds' THEN 'ACCEPTED'
        ELSE 'PLACED'
      END,
      updated_at = now()
      FROM orders parent
      WHERE suborder.order_id = parent.id
        AND parent.id = ${orderId} AND parent.user_id = ${userId}
        AND suborder.status <> 'CANCELLED'
        AND suborder.status IS DISTINCT FROM CASE
          WHEN now() - suborder.created_at >= interval '120 seconds' THEN 'DELIVERED'
          WHEN now() - suborder.created_at >= interval '60 seconds' THEN 'OUT_FOR_DELIVERY'
          WHEN now() - suborder.created_at >= interval '30 seconds' THEN 'PREPARING'
          WHEN now() - suborder.created_at >= interval '15 seconds' THEN 'ACCEPTED'
          ELSE 'PLACED'
        END
    `,
    db`
      WITH status_summary AS (
        SELECT suborder.order_id,
               COUNT(*) FILTER (WHERE suborder.status <> 'CANCELLED') AS active_count,
               MIN(CASE suborder.status
                 WHEN 'PLACED' THEN 0
                 WHEN 'ACCEPTED' THEN 1
                 WHEN 'PREPARING' THEN 2
                 WHEN 'OUT_FOR_DELIVERY' THEN 3
                 WHEN 'DELIVERED' THEN 4
               END) FILTER (WHERE suborder.status <> 'CANCELLED') AS earliest_stage
        FROM restaurant_suborders suborder
        WHERE suborder.order_id = ${orderId}
        GROUP BY suborder.order_id
      ), desired_status AS (
        SELECT order_id,
               CASE
                 WHEN active_count = 0 THEN 'CANCELLED'
                 WHEN earliest_stage = 4 THEN 'DELIVERED'
                 WHEN earliest_stage = 3 THEN 'OUT_FOR_DELIVERY'
                 WHEN earliest_stage = 2 THEN 'PREPARING'
                 WHEN earliest_stage = 1 THEN 'ACCEPTED'
                 ELSE 'PLACED'
               END AS status
        FROM status_summary
      )
      UPDATE orders parent
      SET status = desired.status, updated_at = now()
      FROM desired_status desired
      WHERE parent.id = ${orderId} AND parent.user_id = ${userId}
        AND parent.status <> 'CANCELLED'
        AND parent.status IS DISTINCT FROM desired.status
    `,
  ]);
}

export async function getOrderForUser(userId: string, orderId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
    throw new HttpError("Invalid order ID", 400);
  }
  await advanceOrderStatus(userId, orderId);
  const rows = await db`
    SELECT parent.id AS order_id, parent.status, parent.total,
           parent.created_at, parent.updated_at,
           suborder.id AS suborder_id, suborder.restaurant_id,
           suborder.status AS suborder_status, suborder.eta_minutes,
           item.id AS item_id, item.dish_id, item.dish_name,
           item.unit_price, item.quantity
    FROM orders parent
    LEFT JOIN restaurant_suborders suborder ON suborder.order_id = parent.id
    LEFT JOIN order_items item ON item.suborder_id = suborder.id
    WHERE parent.id = ${orderId} AND parent.user_id = ${userId}
    ORDER BY suborder.restaurant_id, item.created_at
  ` as OrderRow[];
  if (rows.length === 0) throw new HttpError("Order not found", 404);

  const first = rows[0];
  const suborders = new Map<string, {
    id: string;
    restaurantId: string;
    restaurant: string;
    status: OrderStatus;
    etaMinutes: number;
    items: Array<{ dishId: string; name: string; price: number; quantity: number }>;
  }>();
  for (const row of rows) {
    if (!row.suborder_id || !row.restaurant_id || !row.suborder_status || row.eta_minutes === null) continue;
    let suborder = suborders.get(row.suborder_id);
    if (!suborder) {
      suborder = {
        id: row.suborder_id,
        restaurantId: row.restaurant_id,
        restaurant: getRestaurantById(row.restaurant_id)?.name ?? row.restaurant_id,
        status: row.suborder_status,
        etaMinutes: row.eta_minutes,
        items: [],
      };
      suborders.set(row.suborder_id, suborder);
    }
    if (row.item_id && row.dish_id && row.dish_name !== null
      && row.unit_price !== null && row.quantity !== null) {
      suborder.items.push({
        dishId: row.dish_id,
        name: row.dish_name,
        price: row.unit_price,
        quantity: row.quantity,
      });
    }
  }

  return {
    id: first.order_id,
    status: first.status,
    total: first.total,
    createdAt: new Date(first.created_at).toISOString(),
    updatedAt: new Date(first.updated_at).toISOString(),
    simulated: true,
    suborders: [...suborders.values()],
  };
}

export async function listOrdersForUser(userId: string) {
  const rows = await db`
    SELECT id FROM orders WHERE user_id = ${userId}
    ORDER BY created_at DESC LIMIT 50
  `;
  return Promise.all(rows.map(row => getOrderForUser(userId, String(row.id))));
}

export async function cancelOrderForUser(userId: string, orderId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
    throw new HttpError("Invalid order ID", 400);
  }
  await advanceOrderStatus(userId, orderId);

  const rows = await db`
    WITH locked_suborders AS MATERIALIZED (
      SELECT suborder.id, suborder.order_id, suborder.status
      FROM restaurant_suborders suborder
      JOIN orders parent ON parent.id = suborder.order_id
      WHERE parent.id = ${orderId} AND parent.user_id = ${userId}
      ORDER BY suborder.id
      FOR UPDATE OF suborder
    ), eligible_order AS MATERIALIZED (
      SELECT parent.id
      FROM orders parent
      WHERE parent.id = ${orderId} AND parent.user_id = ${userId}
        AND parent.status IN ('PLACED', 'ACCEPTED')
        AND EXISTS (SELECT 1 FROM locked_suborders)
        AND NOT EXISTS (
          SELECT 1 FROM locked_suborders
          WHERE status NOT IN ('PLACED', 'ACCEPTED')
        )
      FOR UPDATE
    ), cancelled_suborders AS (
      UPDATE restaurant_suborders suborder
      SET status = 'CANCELLED', updated_at = now()
      FROM locked_suborders locked, eligible_order eligible
      WHERE suborder.id = locked.id AND suborder.order_id = eligible.id
      RETURNING suborder.order_id
    ), cancelled_order AS (
      UPDATE orders parent
      SET status = 'CANCELLED', cancelled_at = now(), updated_at = now()
      FROM eligible_order eligible
      WHERE parent.id = eligible.id
        AND EXISTS (SELECT 1 FROM cancelled_suborders)
      RETURNING parent.id
    )
    SELECT id FROM cancelled_order
  `;

  if (rows.length === 0) {
    const owned = await db`SELECT id FROM orders WHERE id = ${orderId} AND user_id = ${userId}`;
    if (owned.length === 0) throw new HttpError("Order not found", 404);
    throw new HttpError("Order can no longer be cancelled", 409);
  }
  return getOrderForUser(userId, orderId);
}
