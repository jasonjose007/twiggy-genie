"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { apiRequest } from "@/components/api";

const cities = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const diets = ["veg", "jain", "eggetarian", "nonveg"];
const allergens = ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"];

type Profile = {
  email: string | null;
  city: string;
  diet: string;
  allergens: string[];
  budget: number;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
};

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [coordinates, setCoordinates] = useState({ latitude: "", longitude: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    apiRequest<{ user: Profile }>("/api/profile")
      .then(({ user }) => {
        setProfile(user);
        setCoordinates({
          latitude: user.latitude === null ? "" : String(user.latitude),
          longitude: user.longitude === null ? "" : String(user.longitude),
        });
      })
      .catch(reason => setError(reason instanceof Error ? reason.message : "Could not load profile"))
      .finally(() => setLoading(false));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const body = {
        city: profile.city,
        diet: profile.diet,
        allergens: profile.allergens,
        budget: profile.budget,
        address: profile.address?.trim() || null,
        latitude: coordinates.latitude === "" ? null : Number(coordinates.latitude),
        longitude: coordinates.longitude === "" ? null : Number(coordinates.longitude),
      };
      const result = await apiRequest<{ user: Profile }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setProfile(result.user);
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save profile");
    } finally {
      setSaving(false);
    }
  }

  function toggleAllergen(allergen: string) {
    setProfile(current => current && ({
      ...current,
      allergens: current.allergens.includes(allergen)
        ? current.allergens.filter(item => item !== allergen)
        : [...current.allergens, allergen],
    }));
  }

  if (loading) return <div className="content-width page-loading" role="status">Loading your profile…</div>;
  if (!profile) return <div className="content-width page-loading"><p className="form-error" role="alert">{error || "Sign in to edit your profile."}</p><Link className="button" href="/login">Sign in</Link></div>;

  return (
    <div className="content-width page-section">
      <div className="page-heading">
        <p className="eyebrow">Your preferences</p>
        <h1>Food profile</h1>
        <p className="muted">Twiggy Genie uses these settings to filter dishes before showing them to you.</p>
      </div>
      <form className="form-card profile-form" onSubmit={submit}>
        <p className="account-email">Account <strong>{profile.email ?? "Evaluation profile"}</strong></p>
        <div className="field-row">
          <label>
            City
            <select value={profile.city} onChange={event => setProfile({ ...profile, city: event.target.value })}>
              {cities.map(city => <option key={city}>{city}</option>)}
            </select>
          </label>
          <label>
            Diet
            <select value={profile.diet} onChange={event => setProfile({ ...profile, diet: event.target.value })}>
              {diets.map(diet => <option key={diet} value={diet}>{diet === "nonveg" ? "Non-vegetarian" : diet[0].toUpperCase() + diet.slice(1)}</option>)}
            </select>
          </label>
        </div>
        <label>
          Meal budget (₹)
          <input type="number" min="1" max="100000" step="1" required value={profile.budget} onChange={event => setProfile({ ...profile, budget: Number(event.target.value) })} />
        </label>
        <fieldset className="allergen-picker">
          <legend>Allergens to exclude</legend>
          <div className="check-grid">
            {allergens.map(item => (
              <label className="check-label" key={item}>
                <input type="checkbox" checked={profile.allergens.includes(item)} onChange={() => toggleAllergen(item)} />
                {item.replace("_", " ")}
              </label>
            ))}
          </div>
        </fieldset>
        <label>
          Address note <span className="field-note">Optional; private to your profile.</span>
          <input maxLength={300} value={profile.address ?? ""} onChange={event => setProfile({ ...profile, address: event.target.value })} placeholder="Neighbourhood or delivery note" />
        </label>
        <div className="field-row">
          <label>
            Latitude <span className="field-note">Optional</span>
            <input type="number" min="-90" max="90" step="any" value={coordinates.latitude} onChange={event => setCoordinates({ ...coordinates, latitude: event.target.value })} />
          </label>
          <label>
            Longitude <span className="field-note">Optional</span>
            <input type="number" min="-180" max="180" step="any" value={coordinates.longitude} onChange={event => setCoordinates({ ...coordinates, longitude: event.target.value })} />
          </label>
        </div>
        <p className="field-note">Without coordinates, delivery estimates use an approximate city-centre location and a fixed 20 km/h speed.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {saved && <p className="form-success" role="status">Profile saved.</p>}
        <button className="button" type="submit" disabled={saving}>{saving ? "Saving…" : "Save preferences"}</button>
      </form>
    </div>
  );
}
