import { describe, expect, it } from "vitest";
import { capability } from "../../src/api/roomSchemas";
const cap=(reason:string|null)=>({name:"text.generate" as const,available:false,reason,execution_mode:"disabled" as const,requires_confirmation:false});
describe("room capability reason lone combining marks",()=>{
 it("refuses an unavailable reason of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]) expect(capability.safeParse(cap(v)).success).toBe(false);
 });
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301 offline","\u0903","offline"]) expect(capability.safeParse(cap(v)).success).toBe(true);
 });
});
