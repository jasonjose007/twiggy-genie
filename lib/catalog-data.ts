import dishesData from "../data/twiggy_genie_v1/dishes.json" with { type: "json" };
import restaurantsData from "../data/twiggy_genie_v1/restaurants.json" with { type: "json" };
import {
  matchesAllergies,
  matchesDiet,
  searchCatalog,
  type CatalogQuery,
  type Coordinates,
  type Diet,
  type Dish,
  type Restaurant,
} from "./catalog.ts";

const restaurants: Restaurant[] = restaurantsData;
const dishes: Dish[] = dishesData;
export const SUPPORTED_CITIES = [...new Set(restaurants.map(restaurant => restaurant.city))].sort();

export type CatalogProfile = {
  city: string;
  diet: Diet;
  allergens: string[];
  latitude?: number | null;
  longitude?: number | null;
};

export type ProfileSearchFilters = Partial<Pick<
  CatalogQuery,
  "cuisine" | "maxPrice" | "minRating" | "minSpiceLevel" | "maxPrepMinutes" | "maxEtaMinutes" | "limit"
>> & { query?: string };

const normal = (value: string) => value.trim().toLowerCase();

export function getRestaurantById(restaurantId: string): Restaurant | undefined {
  return restaurants.find(restaurant => restaurant.id === restaurantId);
}

export function getCityCenter(city: string): Coordinates | undefined {
  const cityRestaurants = restaurants.filter(restaurant =>
    restaurant.city.trim().toLowerCase() === city.trim().toLowerCase());
  if (cityRestaurants.length === 0) return undefined;
  return {
    lat: cityRestaurants.reduce((sum, restaurant) => sum + restaurant.lat, 0) / cityRestaurants.length,
    lng: cityRestaurants.reduce((sum, restaurant) => sum + restaurant.lng, 0) / cityRestaurants.length,
  };
}

export function getDishById(dishId: string): Dish | undefined {
  return dishes.find(dish => dish.id === dishId);
}

export function getDishForRestaurant(
  dishId: string,
  restaurantId: string,
): Dish | undefined {
  const dish = getDishById(dishId);
  return dish?.restaurant_id === restaurantId ? dish : undefined;
}

export function getOrderableDish(
  dishId: string,
  restaurantId: string,
  profile: CatalogProfile,
): Dish | undefined {
  const restaurant = getRestaurantById(restaurantId);
  const dish = getDishForRestaurant(dishId, restaurantId);

  if (!restaurant || restaurant.is_open !== true
    || normal(restaurant.city) !== normal(profile.city)
    || !dish || !matchesDiet(dish, profile.diet)
    || !matchesAllergies(dish, profile.allergens)) {
    return undefined;
  }

  return dish;
}

export function getAvailableMenu(
  restaurantId: string,
  profile: CatalogProfile,
): Dish[] {
  const restaurant = getRestaurantById(restaurantId);
  if (!restaurant || restaurant.is_open !== true
    || normal(restaurant.city) !== normal(profile.city)) {
    return [];
  }

  return dishes.filter(dish =>
    dish.restaurant_id === restaurantId
    && matchesDiet(dish, profile.diet)
    && matchesAllergies(dish, profile.allergens));
}

export function searchProfileCatalog(
  profile: CatalogProfile,
  filters: ProfileSearchFilters = {},
) {
  const userLocation = profile.latitude != null && profile.longitude != null
    ? { lat: profile.latitude, lng: profile.longitude }
    : getCityCenter(profile.city);
  if (!userLocation) throw new RangeError("No location estimate exists for this supported city");

  const results = searchCatalog(restaurants, dishes, {
    city: profile.city,
    diet: profile.diet,
    allergens: profile.allergens,
    query: filters.query,
    cuisine: filters.cuisine,
    maxPrice: filters.maxPrice,
    minRating: filters.minRating,
    minSpiceLevel: filters.minSpiceLevel,
    maxPrepMinutes: filters.maxPrepMinutes,
    maxEtaMinutes: filters.maxEtaMinutes,
    userLocation,
    limit: filters.limit ?? 20,
  });
  return results;
}
