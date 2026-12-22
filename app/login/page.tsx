"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { apiRequest } from "@/components/api";

const cities = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const diets = ["veg", "jain", "eggetarian", "nonveg"];
const allergens = ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"];

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState("veg");
  const [budget, setBudget] = useState("1500");
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const path = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const profile = {
        city,
        diet,
        allergens: selectedAllergens,
        budget: Number(budget),
        address: null,
        latitude: null,
        longitude: null,
      };
      await apiRequest(path, {
        method: "POST",
        body: JSON.stringify(mode === "login" ? { email, password } : { email, password, ...profile }),
      });
      router.replace("/chat");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  function toggleAllergen(allergen: string) {
    setSelectedAllergens(current => current.includes(allergen)
      ? current.filter(item => item !== allergen)
      : [...current, allergen]);
  }

  return (
    <div className="content-width narrow-page">
      <section className="form-card">
        <p className="eyebrow">{mode === "login" ? "Welcome back" : "A table just for you"}</p>
        <h1>{mode === "login" ? "Sign in to Twiggy Genie" : "Create your account"}</h1>
        <p className="muted">Your profile preferences stay private and shape your menu suggestions.</p>
        <form className="stack-form" onSubmit={submit}>
          <label>
            Email
            <input autoComplete="email" type="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
          </label>
          <label>
            Password
            <input
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              type="password"
              required
              minLength={12}
              maxLength={128}
              value={password}
              onChange={event => setPassword(event.target.value)}
            />
            <span className="field-note">Use at least 12 characters.</span>
          </label>

          {mode === "register" && (
            <fieldset className="profile-fields">
              <legend>Your food profile</legend>
              <div className="field-row">
                <label>
                  City
                  <select value={city} onChange={event => setCity(event.target.value)}>
                    {cities.map(item => <option key={item}>{item}</option>)}
                  </select>
                </label>
                <label>
                  Diet
                  <select value={diet} onChange={event => setDiet(event.target.value)}>
                    {diets.map(item => <option key={item} value={item}>{item === "nonveg" ? "Non-vegetarian" : item[0].toUpperCase() + item.slice(1)}</option>)}
                  </select>
                </label>
              </div>
              <label>
                Meal budget (₹)
                <input type="number" min="1" max="100000" step="1" required value={budget} onChange={event => setBudget(event.target.value)} />
              </label>
              <fieldset className="allergen-picker">
                <legend>Allergens to exclude</legend>
                <div className="check-grid">
                  {allergens.map(item => (
                    <label className="check-label" key={item}>
                      <input type="checkbox" checked={selectedAllergens.includes(item)} onChange={() => toggleAllergen(item)} />
                      {item.replace("_", " ")}
                    </label>
                  ))}
                </div>
              </fieldset>
            </fieldset>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-full" type="submit" disabled={busy}>
            {busy ? "One moment…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
        <p className="form-switch">
          {mode === "login" ? "New here?" : "Already have an account?"}{" "}
          <button type="button" className="text-button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
            {mode === "login" ? "Create an account" : "Sign in"}
          </button>
        </p>
        <p className="form-footnote"><Link href="/">Back to home</Link></p>
      </section>
    </div>
  );
}
