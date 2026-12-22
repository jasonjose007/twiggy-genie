import "server-only";
import { addCartItem, getCart } from "./cart-service";
import { getAvailableMenu, getRestaurantById, searchProfileCatalog } from "./catalog-data.ts";
import { db } from "./db";
import { HttpError, InputError, ValidationError } from "./http";
import { cancelOrderForUser, getOrderForUser } from "./order-status";
import { createOrderPreview, placeSimulatedOrder } from "./order-service";
import type { UserProfile } from "./profile-validation.ts";
import { planFoodSearch, isDemoFoodPrompt, type ModelUsage } from "./llm-search";
import { allowModelInference } from "./rate-limit";

type SearchMatch = {
  dishId: string;
  name: string;
  restaurant: string;
  price: number;
};

type ChatMessage = { role: "user" | "assistant"; content: string };
const cuisineLabels = ["South Indian", "North Indian", "Chinese", "Biryani", "Desserts", "Healthy", "Seafood", "Street Food"];

function parseSearch(message: string) {
  const quantityMatch = /\b(?:order|add|get|buy)\s+(\d{1,2})\s+(.+?)(?:\s+for\s+(?:the\s+)?office)?(?:[,!?]|$)/i.exec(message);
  const quantity = quantityMatch ? Number(quantityMatch[1]) : undefined;
  const cuisine = cuisineLabels.find(label => message.toLowerCase().includes(label.toLowerCase()))
    ?? (/\bdessert\b/i.test(message) ? "Desserts" : undefined);
  const priceMatch = /\b(?:under|below|less than|up to|upto)\s+(?:₹|rs\.?\s*)?(\d+)\b/i.exec(message);
  const timeMatch = /\b(?:arrive|arrives|delivery|delivered|eta)\b.{0,30}?\b(?:in|within|under|less than)?\s*(\d+)\s*(?:minutes?|mins?)\b/i.exec(message)
    ?? /\b(?:in|within)\s+(\d+)\s*(?:minutes?|mins?)\b/i.exec(message);
  let query = quantityMatch ? quantityMatch[2] : message;
  query = query.toLowerCase()
    .replace(/,.*/, " ")
    .replace(/\b(?:no|without|allergic to|allergy to)\s+(?:peanuts?|tree nuts?|gluten|dairy|soy|eggs?|shellfish)\b/gi, " ")
    .replace(/\b(?:i am|i'm)\s+(?:a\s+)?(?:vegetarian|vegan|jain|non.?veg)\b/gi, " ")
    .replace(/\b(?:arrives?|delivery|delivered|eta)\b.*$/i, " ")
    .replace(/\b(?:under|below|less than|up to|upto)\s+(?:₹|rs\.?\s*)?\d+\b/gi, " ")
    .replace(/\b(?:in|within)\s+\d+\s*(?:minutes?|mins?)\b/gi, " ")
    .replace(/^(?:i would like|i'd like|i want|can i get|could i get|get me|show me|search for|search|order from|order|please|from)\s+/i, "")
    .replace(/\b(?:something|food|meal|for me|for|that|the|a|an|please|lunch|dinner|breakfast|snack|dessert|light|nice|good|tasty|vegetarian|vegan|jain|non.?veg|spicy|hot|one|two|three|four|five|six|seven|eight|nine|ten|\d+|people|person)\b/gi, " ")
    .replace(/\b([a-z]+)ies\b/gi, "$1y")
    .replace(/\b([a-z]+)s\b/gi, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return {
    query: query || undefined,
    cuisine,
    quantity,
    maxPrice: priceMatch ? Number(priceMatch[1]) : undefined,
    maxEtaMinutes: timeMatch ? Number(timeMatch[1]) : undefined,
    minSpiceLevel: /\b(?:spicy|hot)\b/i.test(message) ? 3 : undefined,
  };
}

function isExpectedError(error: unknown): error is HttpError | InputError | ValidationError {
  return error instanceof HttpError || error instanceof InputError || error instanceof ValidationError;
}

async function saveTurn(userId: string, role: "user" | "assistant" | "tool", content: string) {
  await db`INSERT INTO chat_turns (user_id, role, content) VALUES (${userId}, ${role}, ${content})`;
}

async function recentMessages(userId: string): Promise<ChatMessage[]> {
  const rows = await db`
    SELECT role, content FROM (
      SELECT id, role, content FROM chat_turns
      WHERE user_id = ${userId} AND role IN ('user', 'assistant')
      ORDER BY id DESC LIMIT 12
    ) recent ORDER BY id
  ` as ChatMessage[];
  return rows;
}

export async function getChatHistory(userId: string): Promise<ChatMessage[]> {
  return recentMessages(userId);
}

async function previousSearch(userId: string): Promise<SearchMatch[]> {
  const rows = await db`
    SELECT content FROM chat_turns
    WHERE user_id = ${userId} AND role = 'tool'
    ORDER BY id DESC LIMIT 1
  ` as Array<{ content: string }>;
  if (!rows[0]) return [];
  const stored: unknown = JSON.parse(rows[0].content);
  if (typeof stored !== "object" || stored === null || !("matches" in stored)
    || !Array.isArray(stored.matches)) {
    throw new Error("Stored chat search context is invalid");
  }
  return stored.matches as SearchMatch[];
}

// Profile always stays local. The evaluator user is synthetic; browser users must opt in.
export async function processChatMessage(profile: UserProfile, rawMessage: string, allowModel?: boolean) {
  const message = rawMessage.trim();
  if (!message || message.length > 1000) {
    throw new InputError("Message must contain 1 to 1,000 characters");
  }
  await saveTurn(profile.id, "user", message);

  const toolCalls: string[] = [];
  let data: unknown = null;
  let reply: string;
  let mode: "deterministic" | "groq" = "deterministic";
  let usage: ModelUsage | null = null;
  const blockedApproval = /^(?:yes|yeah|yep|ok|okay|confirm|place(?: the)? order)\b/i.test(message);
  const explicitPlace = /^place\s+([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i.exec(message);
  const addById = /^(?:add\s+)?(D[0-9]{4})(?:\s*(?:x|×|\s)\s*(\d{1,3}))?$/i.exec(message);
  const addByPosition = /^add\s+(?:the\s+)?(first|second|third)\s+(?:result|one)(?:\s*(?:x|×)\s*(\d{1,3}))?$/i.exec(message);
  const menuRequest = /^menu\s+(R[0-9]{3})$/i.exec(message);
  const trackRequest = /^track\s+([0-9a-f-]{36})$/i.exec(message);
  const cancelRequest = /^cancel\s+([0-9a-f-]{36})$/i.exec(message);
  const vagueRequest = /^(?:something(?:\s+(?:nice|good|tasty))?|make it (?:one|two|three|\d+))$/i.test(message);

  try {
    if (blockedApproval) {
      reply = "Chat text is not order approval. Review the current preview and use its separate confirmation controls; nothing was placed.";
    } else if (explicitPlace) {
      toolCalls.push("place_order");
      data = await placeSimulatedOrder(profile, explicitPlace[1]);
      reply = "Your simulated order is placed. No restaurant or delivery service was contacted.";
    } else if (addById || addByPosition) {
      let dishId: string;
      if (addById) {
        dishId = addById[1].toUpperCase();
      } else {
        const matches = await previousSearch(profile.id);
        const index = ["first", "second", "third"].indexOf(addByPosition![1].toLowerCase());
        const match = matches[index];
        if (!match) throw new InputError("Search for dishes first, then choose one of the first three results");
        dishId = match.dishId;
      }
      const quantity = Number((addById ?? addByPosition)?.[2] ?? "1");
      toolCalls.push("add_to_cart");
      await addCartItem(profile, dishId, quantity);
      data = await getCart(profile);
      reply = "Added using the catalog's current price and your saved profile restrictions.";
    } else if (menuRequest) {
      toolCalls.push("get_menu");
      const restaurant = getRestaurantById(menuRequest[1].toUpperCase());
      if (!restaurant || !restaurant.is_open
        || restaurant.city.toLowerCase() !== profile.city.toLowerCase()) {
        throw new HttpError("Restaurant is unavailable in your saved city", 404);
      }
      data = {
        restaurant: { id: restaurant.id, name: restaurant.name, cuisine: restaurant.cuisine },
        dishes: getAvailableMenu(restaurant.id, profile).map(dish => ({
          dishId: dish.id,
          name: dish.name,
          price: dish.price,
          diet: dish.veg_type,
          allergens: dish.allergens,
        })),
      };
      reply = "Here is the menu filtered for your saved diet and allergens.";
    } else if (trackRequest) {
      toolCalls.push("track_order");
      data = await getOrderForUser(profile.id, trackRequest[1]);
      reply = "Here is the status of your simulated order.";
    } else if (cancelRequest) {
      toolCalls.push("cancel_order");
      data = await cancelOrderForUser(profile.id, cancelRequest[1]);
      reply = "The simulated order cancellation request is complete.";
    } else if (/^(?:cart|show cart|my cart)$/i.test(message)) {
      toolCalls.push("view_cart");
      const cart = await getCart(profile);
      data = cart;
      reply = cart.items.length
        ? `Your cart has ${cart.items.length} line(s), totaling Rs ${cart.total}.`
        : "Your cart is empty.";
    } else if (/^(?:preview|checkout|review order)$/i.test(message)) {
      toolCalls.push("preview_order");
      data = await createOrderPreview(profile);
      reply = "Review this exact order preview. It is not placed until you approve it separately.";
    } else if (vagueRequest) {
      reply = "What kind of dish or cuisine sounds good? You can also mention a price or delivery-time limit.";
    } else {
      toolCalls.push("search_restaurants");
      const local = parseSearch(message);
      const modelKey = process.env.GROQ_API_KEY;
      const model = (allowModel ?? (profile.email === null)) && modelKey && isDemoFoodPrompt(message)
        && await allowModelInference() ? await planFoodSearch(message, modelKey) : null;
      if (model) usage = model.usage;
      const inferred = model?.filters;
      if (inferred) mode = "groq";
      const minimum = (a?: number, b?: number) => a === undefined ? b : b === undefined ? a : Math.min(a, b);
      const maximum = (a?: number, b?: number) => a === undefined ? b : b === undefined ? a : Math.max(a, b);
      const quantity = local.quantity ?? inferred?.quantity;
      const filters = {
        query: inferred ? inferred.query : local.query,
        cuisine: local.cuisine ?? inferred?.cuisine,
        quantity,
        maxPrice: minimum(minimum(local.maxPrice, inferred?.maxPrice), Math.floor(profile.budget / (quantity ?? 1))),
        maxEtaMinutes: minimum(local.maxEtaMinutes, inferred?.maxEtaMinutes),
        minSpiceLevel: maximum(local.minSpiceLevel, inferred?.minSpiceLevel),
      };
      // New explicitly stated exclusions are additive; the model cannot loosen the saved profile.
      const allergyLabels = [
        ["peanut", "peanuts?"], ["tree_nut", "tree[ _-]?nuts?"], ["gluten", "gluten"],
        ["soy", "soy"], ["dairy", "dairy"], ["egg", "eggs?"], ["shellfish", "shellfish"],
      ];
      const extraAllergens = allergyLabels.filter(([, pattern]) =>
        new RegExp("\\b(?:no|without|allergic to|allergy to)\\s+" + pattern + "\\b", "i").test(message)
      ).map(([label]) => label);
      const searchProfile = { ...profile, allergens: [...new Set([...profile.allergens, ...extraAllergens])] };
      const matches = searchProfileCatalog(searchProfile, { ...filters, limit: 5 });
      data = matches;
      if (filters.quantity && matches[0]) {
        const estimatedTotal = matches[0].price * filters.quantity;
        reply = estimatedTotal > 2000
          ? `This estimate is ${estimatedTotal} rupees. Orders over Rs 2,000 need a separate second approval after preview; this request was not added to your cart.`
          : `I found a possible match at ${matches[0].price} rupees each. Nothing was added; choose a result or add its catalog ID.`;
      } else if (filters.quantity) {
        reply = "I couldn't find an eligible match in your city, so nothing was added. If a later cart total exceeds Rs 2,000, it will need a separate second approval.";
      } else {
        reply = matches.length
          ? "Here are matching open dishes, filtered for your saved profile."
          : "No eligible dishes matched that search. Try another dish or cuisine.";
      }
      const memory = JSON.stringify({
        matches: matches.map(match => ({
          dishId: match.dishId,
          name: match.name,
          restaurant: match.restaurant,
          price: match.price,
        })),
      });
      await saveTurn(profile.id, "tool", memory);
    }
  } catch (error) {
    if (!isExpectedError(error)) throw error;
    reply = error.message;
    data = null;
  }

  await saveTurn(profile.id, "assistant", reply);
  return {
    reply,
    data,
    toolCalls,
    messages: await recentMessages(profile.id),
    mode,
    usage,
  } as const;
}
