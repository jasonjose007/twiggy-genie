import assert from "node:assert/strict";
import { test } from "node:test";
import { planFoodSearch, searchPlanSchema, isDemoFoodPrompt } from "../lib/llm-search.ts";

test("model plans cannot introduce approval, price override or profile change", () => {
  assert.equal(searchPlanSchema.safeParse({ query:"dosa", confirmationId:"fake" }).success,false);
  assert.equal(searchPlanSchema.safeParse({ maxPrice:-1 }).success,false);
  assert.equal(searchPlanSchema.safeParse({ diet:"nonveg" }).success,false);
  assert.equal(searchPlanSchema.safeParse({ minSpiceLevel:3,maxPrice:300,maxEtaMinutes:30 }).success,true);
});

test("model adapter refuses prompts with obvious contact details", () => {
  assert.equal(isDemoFoodPrompt("my email is private@example.com"),false);
  assert.equal(isDemoFoodPrompt("order something spicy under 300"),true);
});

test("one read-only model tool call is validated and usage recorded", async () => {
  const result=await planFoodSearch("something spicy under 300 within 30 minutes","synthetic-key",async (_url, options) => {
    const body=JSON.parse(options.body);
    assert.equal(body.tools.length,1);
    assert.equal(body.tools[0].function.name,"search_restaurants");
    return Response.json({choices:[{message:{tool_calls:[{function:{name:"search_restaurants",arguments:JSON.stringify({minSpiceLevel:3,maxPrice:300,maxEtaMinutes:30})}}]}}],usage:{prompt_tokens:20,completion_tokens:12}});
  });
  assert.equal(result.filters.maxPrice,300);
  assert.equal(result.usage.inputTokens,20);
});

test("unavailable model or invalid tool output fails safe", async () => {
  const failed=await planFoodSearch("dosa","synthetic-key",async ()=>new Response("",{status:429}));
  assert.equal(failed.filters,null);
  const bad=await planFoodSearch("dosa","synthetic-key",async ()=>Response.json({choices:[{message:{tool_calls:[{function:{name:"place_order",arguments:"{}"}}]}}]}));
  assert.equal(bad.filters,null);
  assert.equal(await planFoodSearch("dosa",undefined,async()=>{throw new Error("must not call without key")}),null);
});
