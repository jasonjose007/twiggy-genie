import assert from "node:assert/strict";
import { test } from "node:test";
import { cartTotal, groupByRestaurant } from "../lib/cart.ts";

const first = { dishId: "d1", restaurantId: "r1", quantity: 2, price: 150 };
const second = { dishId: "d2", restaurantId: "r2", quantity: 1, price: 120 };
const third = { dishId: "d3", restaurantId: "r1", quantity: 1, price: 80 };

test("empty cart has no restaurant groups", () => {
  assert.deepEqual(Object.keys(groupByRestaurant([])), []);
});

test("one checkout keeps restaurant items separate", () => {
  const items = [first, second, third];
  const groups = groupByRestaurant(items);
  assert.deepEqual(Object.keys(groups).sort(), ["r1", "r2"]);
  assert.deepEqual(groups.r1, [first, third]);
  assert.deepEqual(groups.r2, [second]);
  assert.deepEqual(items, [first, second, third]);
});

test("cart total uses whole-rupee unit prices and quantities", () => {
  assert.equal(cartTotal([first, second]), 420);
  assert.equal(cartTotal([]), 0);
});

test("cart total rejects invalid quantities and prices", () => {
  for (const quantity of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => cartTotal([{ ...first, quantity }]), /quantity/);
  }
  for (const price of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => cartTotal([{ ...first, price }]), /price/);
  }
});

test("restaurant grouping safely handles special object keys", () => {
  const special = { ...first, restaurantId: "__proto__" };
  assert.deepEqual(groupByRestaurant([special])["__proto__"], [special]);
});
