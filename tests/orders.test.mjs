import assert from "node:assert/strict";
import { test } from "node:test";
import { simulatedStatusForAge } from "../lib/order-lifecycle.ts";

test("simulated delivery progresses from placement to delivery by persisted age", () => {
  assert.equal(simulatedStatusForAge(0), "PLACED");
  assert.equal(simulatedStatusForAge(15_000), "ACCEPTED");
  assert.equal(simulatedStatusForAge(30_000), "PREPARING");
  assert.equal(simulatedStatusForAge(60_000), "OUT_FOR_DELIVERY");
  assert.equal(simulatedStatusForAge(120_000), "DELIVERED");
});

test("order lifecycle rejects invalid elapsed times", () => {
  assert.throws(() => simulatedStatusForAge(-1), /non-negative/);
  assert.throws(() => simulatedStatusForAge(Number.NaN), /non-negative/);
});
