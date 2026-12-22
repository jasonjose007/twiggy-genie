import { db } from "./db";
import type { ProfileInput, UserProfile } from "./profile-validation";

export { validateProfileInput } from "./profile-validation";
export type { ProfileInput, UserProfile } from "./profile-validation";

export async function getUserProfile(userId: string): Promise<UserProfile | undefined> {
  const rows = await db`
    SELECT u.id, u.email, p.city, p.diet, p.allergens, p.budget,
           p.address, p.latitude, p.longitude
    FROM users u JOIN profiles p ON p.user_id = u.id
    WHERE u.id = ${userId}
  `;
  return rows[0] as UserProfile | undefined;
}

export async function updateUserProfile(
  userId: string,
  profile: ProfileInput,
): Promise<UserProfile> {
  await db`
    UPDATE profiles
    SET city = ${profile.city}, diet = ${profile.diet},
        allergens = ${profile.allergens}, budget = ${profile.budget},
        address = ${profile.address}, latitude = ${profile.latitude},
        longitude = ${profile.longitude}, updated_at = now()
    WHERE user_id = ${userId}
  `;
  const updated = await getUserProfile(userId);
  if (!updated) throw new Error("Profile could not be loaded after update");
  return updated;
}
