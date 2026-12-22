import restaurants from "@/data/twiggy_genie_v1/restaurants.json";
import dishes from "@/data/twiggy_genie_v1/dishes.json";
import { DIETS, KNOWN_ALLERGENS, searchCatalog, type Diet } from "@/lib/catalog";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const city = q.get("city")?.trim() || "";
  const diet = q.get("diet")?.trim().toLowerCase() || "";
  const allergens = (q.get("allergens") || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!restaurants.some(r => r.city.toLowerCase() === city.toLowerCase())) return Response.json({ error: "Choose a supported city." }, { status: 400 });
  if (!DIETS.includes(diet as Diet)) return Response.json({ error: "Choose veg, jain, eggetarian or nonveg." }, { status: 400 });
  if (allergens.some(a => !KNOWN_ALLERGENS.includes(a as typeof KNOWN_ALLERGENS[number]))) return Response.json({ error: "Unsupported allergen label." }, { status: 400 });

  function optionalNumber(name: string, max = Number.MAX_SAFE_INTEGER) {
    const raw = q.get(name);
    if (raw === null) return undefined;
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n) || n < 0 || n > max) throw new Error("Invalid " + name);
    return n;
  }
  try {
    const limit = optionalNumber("limit", 100) ?? 30;
    if (!Number.isInteger(limit) || limit < 1) throw new Error("limit must be a whole number from 1 to 100");
    const latitude = optionalNumber("latitude", 90);
    const longitude = optionalNumber("longitude", 180);
    if ((latitude === undefined) !== (longitude === undefined)) {
      throw new Error("latitude and longitude must be provided together");
    }
    if (latitude !== undefined && latitude < -90) throw new Error("latitude must be between -90 and 90");
    if (longitude !== undefined && longitude < -180) throw new Error("longitude must be between -180 and 180");
    const matches = searchCatalog(restaurants, dishes, {
      city, diet: diet as Diet, allergens, cuisine: q.get("cuisine")?.trim(),
      maxPrice: optionalNumber("maxPrice"), minRating: optionalNumber("minRating", 5),
      minSpiceLevel: optionalNumber("minSpiceLevel", 5),
      maxPrepMinutes: optionalNumber("maxPrepMinutes"),
      maxEtaMinutes: optionalNumber("maxEtaMinutes"),
      userLocation: latitude === undefined || longitude === undefined ? undefined : { lat: latitude, lng: longitude },
      limit,
    });
    return Response.json({
      matches,
      notice: "Dietary labels are from the synthetic dataset. ETA estimates use a 20 km/h travel-speed assumption and require latitude/longitude.",
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Invalid filters" }, { status: 400 });
  }
}
