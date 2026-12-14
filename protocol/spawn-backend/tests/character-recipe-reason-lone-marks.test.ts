import { describe, expect, it } from "vitest";
import { characterRecipe } from "../../src/api/characterMediaSchemas";
const recipe=(reason:string|null)=>({recipe_id:"recipe_1",request:{kind:"image" as const,model:"openai/gpt-image-2.5-sunburst",aspect_ratio:"1:1",quality:"auto" as const},max_references:2,max_frame_images:0,upper_bound_micro_usd:"10000",available:false,reason});
describe("character recipe reason lone combining marks",()=>{
 it("refuses an unavailable reason of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]) expect(characterRecipe.safeParse(recipe(v)).success).toBe(false);
 });
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301 offline","\u0903","Provider disabled"]) expect(characterRecipe.safeParse(recipe(v)).success).toBe(true);
 });
});
