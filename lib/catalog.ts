// Read-only catalog filtering. This is not yet account authentication or cart validation.
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];
export type Restaurant = {
  id: string; name: string; city: string; cuisine: string; description: string;
  lat: number; lng: number; rating: number; is_open: boolean;
};
export type Dish = {
  id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
};
export type CatalogQuery = {
  city: string; diet: Diet; allergens: string[]; cuisine?: string; query?: string;
  maxPrice?: number; minRating?: number; minSpiceLevel?: number; maxPrepMinutes?: number; maxEtaMinutes?: number;
  userLocation?: Coordinates; limit: number;
};

export const KNOWN_ALLERGENS = ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"] as const;
const normal = (value: string) => value.trim().toLowerCase();
const ASSUMED_TRAVEL_SPEED_KMH = 20; // Demo estimate; no routing or traffic service is used.

export type Coordinates = { lat: number; lng: number };

export function distanceKm(origin: Coordinates, destination: Coordinates): number {
  for (const point of [origin, destination]) {
    if (!Number.isFinite(point.lat) || point.lat < -90 || point.lat > 90
      || !Number.isFinite(point.lng) || point.lng < -180 || point.lng > 180) {
      throw new RangeError("coordinates must be valid latitude/longitude values");
    }
  }

  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(destination.lat - origin.lat);
  const longitudeDelta = radians(destination.lng - origin.lng);
  const haversine = Math.min(1, Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(origin.lat)) * Math.cos(radians(destination.lat))
    * Math.sin(longitudeDelta / 2) ** 2);

  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function estimateDeliveryEta(
  prepMinutes: number,
  origin: Coordinates,
  destination: Coordinates,
): { distanceKm: number; travelMinutes: number; etaMinutes: number } {
  if (!Number.isFinite(prepMinutes) || prepMinutes < 0) {
    throw new RangeError("prepMinutes must be a non-negative number");
  }
  const distance = distanceKm(origin, destination);
  const travelMinutes = Math.ceil(distance / ASSUMED_TRAVEL_SPEED_KMH * 60);
  return {
    distanceKm: Math.round(distance * 10) / 10,
    travelMinutes,
    etaMinutes: Math.ceil(prepMinutes) + travelMinutes,
  };
}

export function matchesDiet(dish: Dish, diet: Diet): boolean {
  if (!["veg", "egg", "nonveg"].includes(dish.veg_type)) return false;
  switch (diet) {
    case "veg": return dish.veg_type === "veg";
    case "jain": return dish.veg_type === "veg" && dish.jain_friendly === true;
    case "eggetarian": return dish.veg_type !== "nonveg";
    case "nonveg": return true;
    default: return false;
  }
}

export function matchesAllergies(dish: Dish, allergens: string[]): boolean {
  const known = new Set<string>(KNOWN_ALLERGENS);
  const selected = allergens.map(normal);
  if (selected.some(a => !known.has(a))) return false;
  // Missing or unrecognized labels do not prove safety.
  if (!Array.isArray(dish.allergens) || dish.allergens.some(a => typeof a !== "string" || !known.has(normal(a)))) return false;
  const contains = new Set(dish.allergens.map(normal));
  return selected.every(a => !contains.has(a));
}

export function searchCatalog(restaurants: Restaurant[], dishes: Dish[], q: CatalogQuery) {
  if (q.maxEtaMinutes !== undefined && !q.userLocation) {
    throw new Error("userLocation is required when filtering by ETA");
  }
  if (q.maxEtaMinutes !== undefined
    && (!Number.isFinite(q.maxEtaMinutes) || q.maxEtaMinutes < 0)) {
    throw new RangeError("maxEtaMinutes must be a non-negative number");
  }
  if (q.minSpiceLevel !== undefined
    && (!Number.isInteger(q.minSpiceLevel) || q.minSpiceLevel < 0 || q.minSpiceLevel > 5)) {
    throw new RangeError("minSpiceLevel must be a whole number from 0 to 5");
  }
  if (q.userLocation) distanceKm(q.userLocation, q.userLocation);
  const query = q.query ? normal(q.query) : "";

  const eligible = new Map(
    restaurants.filter(r => r.is_open === true
      && normal(r.city) === normal(q.city)
      && (!q.cuisine || normal(r.cuisine).includes(normal(q.cuisine)))
      && (q.minRating === undefined || r.rating >= q.minRating))
      .map(r => [r.id, r])
  );
  return dishes.flatMap(d => {
    const r = eligible.get(d.restaurant_id);
    if (!r || !matchesDiet(d, q.diet) || !matchesAllergies(d, q.allergens)
      || (query && !normal(d.name).includes(query)
        && !normal(r.name).includes(query) && !normal(r.cuisine).includes(query))
      || (q.minSpiceLevel !== undefined && d.spice_level < q.minSpiceLevel)
      || !Number.isFinite(d.price) || d.price < 0
      || !Number.isFinite(d.prep_minutes) || d.prep_minutes < 0
      || (q.maxPrice !== undefined && d.price > q.maxPrice)
      || (q.maxPrepMinutes !== undefined && d.prep_minutes > q.maxPrepMinutes)) return [];
    const estimate = q.userLocation
      ? estimateDeliveryEta(d.prep_minutes, q.userLocation, { lat: r.lat, lng: r.lng })
      : null;
    const travelMinutes = estimate?.travelMinutes ?? null;
    const etaMinutes = estimate?.etaMinutes ?? null;
    if (q.maxEtaMinutes !== undefined && (etaMinutes === null || etaMinutes > q.maxEtaMinutes)) return [];
    // Do NOT expose free-form restaurant descriptions to an AI tool.
    return [{
      dishId: d.id, name: d.name, restaurantId: r.id, restaurant: r.name,
      city: r.city, cuisine: r.cuisine, restaurantRating: r.rating, dishRating: d.rating,
      dietType: d.veg_type, jainFriendly: d.jain_friendly, allergens: d.allergens,
      price: d.price, prepMinutes: d.prep_minutes, spiceLevel: d.spice_level,
      distanceKm: estimate?.distanceKm ?? null,
      travelMinutes, etaMinutes,
    }];
  }).sort((a, b) => b.dishRating - a.dishRating || a.price - b.price || a.dishId.localeCompare(b.dishId))
    .slice(0, Math.max(0, Math.min(q.limit, 100)));
}
