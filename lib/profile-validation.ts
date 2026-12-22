import { DIETS, KNOWN_ALLERGENS, type Diet } from "./catalog.ts";
import { SUPPORTED_CITIES } from "./catalog-data.ts";
import { ValidationError } from "./http.ts";

export type ProfileInput = {
  city: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type UserProfile = ProfileInput & {
  id: string;
  email: string | null;
};

const normalized = (value: string) => value.trim().toLowerCase();

export function validateProfileInput(input: unknown): ProfileInput {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError("Profile must be an object");
  }

  const value = input as Record<string, unknown>;
  if (typeof value.city !== "string") throw new ValidationError("city must be a supported city");
  const city = SUPPORTED_CITIES.find(candidate => normalized(candidate) === normalized(value.city as string));
  if (!city) throw new ValidationError("Choose one of the supported cities");

  if (typeof value.diet !== "string" || !DIETS.includes(value.diet as Diet)) {
    throw new ValidationError("Choose veg, jain, eggetarian or nonveg");
  }
  if (!Array.isArray(value.allergens) || value.allergens.some(a =>
    typeof a !== "string" || !KNOWN_ALLERGENS.includes(a as typeof KNOWN_ALLERGENS[number]))) {
    throw new ValidationError("allergens must contain only supported labels");
  }
  if (new Set(value.allergens).size !== value.allergens.length) {
    throw new ValidationError("allergens must not contain duplicates");
  }
  if (!Number.isSafeInteger(value.budget)
    || (value.budget as number) < 1 || (value.budget as number) > 100000) {
    throw new ValidationError("budget must be a whole number from 1 to 100000 rupees");
  }

  const address = value.address === undefined || value.address === null ? null : value.address;
  if (address !== null && (typeof address !== "string" || address.trim().length === 0 || address.length > 300)) {
    throw new ValidationError("address must be between 1 and 300 characters");
  }

  const latitude = value.latitude === undefined || value.latitude === null ? null : value.latitude;
  const longitude = value.longitude === undefined || value.longitude === null ? null : value.longitude;
  if ((latitude === null) !== (longitude === null)
    || (latitude !== null && (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90))
    || (longitude !== null && (typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    throw new ValidationError("latitude and longitude must both be valid coordinate values");
  }

  return {
    city,
    diet: value.diet as Diet,
    allergens: [...value.allergens] as string[],
    budget: value.budget as number,
    address: address === null ? null : address.trim(),
    latitude: latitude as number | null,
    longitude: longitude as number | null,
  };
}
