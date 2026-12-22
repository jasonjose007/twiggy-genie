import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { addCartItem, getCart } from "./cart-service";
import { getAvailableMenu, getRestaurantById, searchProfileCatalog } from "./catalog-data.ts";
import { cancelOrderForUser, getOrderForUser } from "./order-status";
import { createOrderPreview, placeSimulatedOrder } from "./order-service";
import { HttpError, InputError, ValidationError } from "./http";
import type { UserProfile } from "./profile-validation.ts";

const emptyInput = z.object({}).strict();

async function resultFor(action: () => Promise<unknown>) {
  try {
    const result = await action();
    return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
  } catch (error) {
    if (error instanceof HttpError || error instanceof InputError || error instanceof ValidationError) {
      return {
        content: [{ type: "text" as const, text: error.message }],
        isError: true,
      };
    }
    throw error;
  }
}

export function createMcpServer(profile: UserProfile): McpServer {
  const server = new McpServer({ name: "twiggy-genie", version: "1.0.0" });

  server.registerTool(
    "search_restaurants",
    {
      title: "Search restaurants",
      description: "Search open restaurants and eligible dishes in the authenticated profile's city, diet, and allergen settings.",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(100).optional(),
        cuisine: z.string().trim().min(1).max(80).optional(),
        maxPrice: z.number().int().min(0).max(100000).optional(),
        minRating: z.number().min(0).max(5).optional(),
        minSpiceLevel: z.number().int().min(0).max(5).optional(),
        maxPrepMinutes: z.number().int().min(0).max(240).optional(),
        maxEtaMinutes: z.number().int().min(0).max(360).optional(),
        limit: z.number().int().min(1).max(20).optional(),
      }).strict(),
    },
    args => resultFor(async () => ({
      matches: searchProfileCatalog(profile, args),
      etaAssumption: "20 km/h travel speed; city-centre estimate when profile coordinates are absent",
    })),
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get a restaurant menu",
      description: "Return only menu dishes eligible for the authenticated profile at an open restaurant.",
      inputSchema: z.object({ restaurantId: z.string().regex(/^R[0-9]{3}$/) }).strict(),
    },
    ({ restaurantId }) => resultFor(async () => {
      const restaurant = getRestaurantById(restaurantId);
      if (!restaurant) throw new HttpError("Unknown restaurant ID", 404);
      if (!restaurant.is_open || restaurant.city.toLowerCase() !== profile.city.toLowerCase()) {
        throw new HttpError("Restaurant is unavailable in the authenticated profile's city", 409);
      }
      return {
        restaurant: { id: restaurant.id, name: restaurant.name, cuisine: restaurant.cuisine },
        dishes: getAvailableMenu(restaurantId, profile).map(dish => ({
          dishId: dish.id,
          name: dish.name,
          diet: dish.veg_type,
          jainFriendly: dish.jain_friendly,
          allergens: dish.allergens,
          price: dish.price,
          prepMinutes: dish.prep_minutes,
          rating: dish.rating,
        })),
      };
    }),
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add to cart",
      description: "Add a catalog dish by ID and quantity; price and restaurant are resolved by the server.",
      inputSchema: z.object({
        dishId: z.string().regex(/^D[0-9]{4}$/),
        quantity: z.number().int().min(1).max(100),
      }).strict(),
    },
    ({ dishId, quantity }) => resultFor(async () => {
      await addCartItem(profile, dishId, quantity);
      return getCart(profile);
    }),
  );

  server.registerTool(
    "view_cart",
    { title: "View cart", description: "View the authenticated user's cart grouped by restaurant.", inputSchema: emptyInput },
    () => resultFor(() => getCart(profile)),
  );

  server.registerTool(
    "preview_order",
    { title: "Preview order", description: "Create an expiring authoritative order preview; this does not place an order.", inputSchema: emptyInput },
    () => resultFor(() => createOrderPreview(profile)),
  );

  server.registerTool(
    "place_order",
    {
      title: "Place simulated order",
      description: "Place a simulated order only after the user has separately approved its current preview.",
      inputSchema: z.object({ confirmationId: z.string().uuid() }).strict(),
    },
    ({ confirmationId }) => resultFor(() => placeSimulatedOrder(profile, confirmationId)),
  );

  server.registerTool(
    "track_order",
    {
      title: "Track order",
      description: "Track one of the authenticated user's simulated orders.",
      inputSchema: z.object({ orderId: z.string().uuid() }).strict(),
    },
    ({ orderId }) => resultFor(() => getOrderForUser(profile.id, orderId)),
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel order",
      description: "Cancel the authenticated user's order only while every restaurant suborder is before PREPARING.",
      inputSchema: z.object({ orderId: z.string().uuid() }).strict(),
    },
    ({ orderId }) => resultFor(() => cancelOrderForUser(profile.id, orderId)),
  );

  return server;
}
