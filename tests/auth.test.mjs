import assert from "node:assert/strict";
import { test } from "node:test";
import { validateProfileInput } from "../lib/profile-validation.ts";
import { assertAllowedKeys, InputError } from "../lib/http.ts";
import { createSessionToken, hashPassword, hashSessionToken, verifyPassword } from "../lib/security.ts";

test("session credentials are random and only stored as hashes", () => {
  const first = createSessionToken();
  const second = createSessionToken();

  assert.notEqual(first, second);
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.match(hashSessionToken(first), /^[0-9a-f]{64}$/);
  assert.notEqual(hashSessionToken(first), first);
});

test("passwords use salted scrypt hashes and verify without timing shortcuts", async () => {
  const hash = await hashPassword("correct horse battery staple");
  assert.match(hash, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(await verifyPassword("correct horse battery staple", hash), true);
  assert.equal(await verifyPassword("incorrect password", hash), false);
  await assert.rejects(verifyPassword("anything", "unsupported"), /unsupported format/);
});

test("profiles normalize supported cities and reject unsafe constraints", () => {
  const profile = validateProfileInput({
    city: "  chennai ",
    diet: "jain",
    allergens: ["peanut"],
    budget: 1200,
  });
  assert.equal(profile.city, "Chennai");
  assert.equal(profile.address, null);
  assert.equal(profile.latitude, null);

  for (const invalid of [
    { city: "Atlantis", diet: "veg", allergens: [], budget: 500 },
    { city: "Chennai", diet: "jain", allergens: ["unknown"], budget: 500 },
    { city: "Chennai", diet: "veg", allergens: [], budget: 0 },
    { city: "Chennai", diet: "veg", allergens: [], budget: 500, latitude: 13 },
  ]) {
    assert.throws(() => validateProfileInput(invalid), /supported|allergens|budget|coordinate/);
  }
});

test("profile API field allowlist rejects caller-supplied user IDs", () => {
  assert.throws(
    () => assertAllowedKeys({ city: "Chennai", userId: "another-user" }, ["city"]),
    InputError,
  );
});
