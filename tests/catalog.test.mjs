import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { matchesDiet, matchesAllergies, searchCatalog } from "../lib/catalog.ts";
import { getAvailableMenu, getDishForRestaurant, getOrderableDish } from "../lib/catalog-data.ts";
const restaurants = JSON.parse(readFileSync(new URL("../data/twiggy_genie_v1/restaurants.json", import.meta.url), "utf8"));
const dishes = JSON.parse(readFileSync(new URL("../data/twiggy_genie_v1/dishes.json", import.meta.url), "utf8"));
const base = {city:"Chennai", diet:"veg", allergens:["peanut"], maxPrice:300, limit:100};
test("diet rules distinguish veg, Jain and egg", () => {
 const egg = {veg_type:"egg", jain_friendly:false};
 const veg = {veg_type:"veg", jain_friendly:false};
 assert.equal(matchesDiet(egg,"veg"),false);
 assert.equal(matchesDiet(egg,"eggetarian"),true);
 assert.equal(matchesDiet(veg,"jain"),false);
 assert.equal(matchesDiet({...veg,jain_friendly:true},"jain"),true);
});
test("allergy checks fail closed", () => {
 assert.equal(matchesAllergies({allergens:["peanut"]},["peanut"]),false);
 assert.equal(matchesAllergies({allergens:["soy"]},["peanut"]),true);
 assert.equal(matchesAllergies({allergens:undefined},["peanut"]),false);
 assert.equal(matchesAllergies({allergens:[]},["unknown"]),false);
});
test("real catalog respects city, open status, budget and allergy", () => {
 const results = searchCatalog(restaurants,dishes,base);
 assert.ok(results.length > 0);
 for(const r of results) {
  assert.equal(r.city,"Chennai");
  assert.equal(r.dietType,"veg");
  assert.ok(r.price<=300);
  assert.ok(!r.allergens.includes("peanut"));
  assert.equal(restaurants.find(x=>x.id===r.restaurantId).is_open,true);
  assert.ok(!("description" in r));
 }
});
test("Jain and max prep filters", () => {
 const results=searchCatalog(restaurants,dishes,{...base,diet:"jain",maxPrepMinutes:20});
 assert.ok(results.length>0);
 assert.ok(results.every(r=>r.jainFriendly && r.dietType==="veg" && r.prepMinutes<=20));
});
test("catalog text and spice filters apply before result limits", () => {
 const results=searchCatalog(restaurants,dishes,{
  ...base, city:"Bengaluru", allergens:[], query:"Dosa", minSpiceLevel:3, limit:5,
 });
 assert.ok(results.length>0 && results.length<=5);
 assert.ok(results.every(result =>
  [result.name, result.restaurant, result.cuisine].some(value =>
   value.toLowerCase().includes("dosa")) && result.spiceLevel>=3));
});
test("unknown allergens and unknown cities return no matches", () => {
 assert.deepEqual(searchCatalog(restaurants,dishes,{...base,allergens:["unknown"]}),[]);
 assert.deepEqual(searchCatalog(restaurants,dishes,{...base,city:"Atlantis"}),[]);
});

test("ETA includes travel time using restaurant coordinates", () => {
 const restaurant = restaurants.find(r => r.id === "R001");
 const dish = dishes.find(d => d.id === "D0001");
 const results = searchCatalog(restaurants,dishes,{
  city: restaurant.city, diet: "veg", allergens: [], limit: 100,
  userLocation: {lat: restaurant.lat, lng: restaurant.lng},
  maxEtaMinutes: dish.prep_minutes,
 });
 const result = results.find(item => item.dishId === dish.id);
 assert.equal(result.etaMinutes, dish.prep_minutes);
 assert.equal(result.travelMinutes, 0);
});

test("ETA filtering requires a valid user location", () => {
 assert.throws(() => searchCatalog(restaurants,dishes,{
  ...base, maxEtaMinutes: 30,
 }), /userLocation/);
 assert.throws(() => searchCatalog(restaurants,dishes,{
  ...base, userLocation: {lat: 91, lng: 0},
 }), /coordinates/);
});

test("menus enforce open status and saved profile restrictions", () => {
 const profile = {city:"Bengaluru",diet:"jain",allergens:["peanut"]};
 const menu = getAvailableMenu("R001",profile);
 assert.ok(menu.length > 0);
 assert.ok(menu.every(d => d.jain_friendly && !d.allergens.includes("peanut")));

 const closedRestaurant = restaurants.find(r => !r.is_open);
 assert.deepEqual(getAvailableMenu(closedRestaurant.id,{
  city:closedRestaurant.city,diet:"veg",allergens:[],
 }),[]);
});

test("dish lookups reject a mismatched restaurant and restricted dish", () => {
 assert.equal(getDishForRestaurant("D0001","R002"),undefined);
 assert.equal(getOrderableDish("D0001","R001",{
  city:"Bengaluru",diet:"veg",allergens:[],
 })?.id,"D0001");
 assert.equal(getOrderableDish("D0001","R001",{
  city:"Bengaluru",diet:"jain",allergens:[],
 }),undefined);
});
