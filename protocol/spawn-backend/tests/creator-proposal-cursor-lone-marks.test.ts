import { describe, expect, it } from "vitest";
import { creatorProposal, creatorRunPage } from "../../src/api/creatorPipelineSchemas";
const digest=`sha256:${"a".repeat(64)}`;
const prop=(phase:string,error:string|null)=>({proposal_id:"p1",instruction:"Make a clip",pipeline_id:"pipe1",room_id:"room1",source_revision:1,source_hash:digest,capability_hash:digest,coordinator_revision:1,phase,quote_hash:digest,quote:{max_budget_micro_usd:"100",per_call_maximum_micro_usd:"10",expires_at:1893456000,model_route_id:"route1",pricing_revision:null},definition:null,error});
describe("creator proposal/cursor lone combining marks",()=>{
 it("refuses a proposal phase/error or run cursor of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]) {
   expect(creatorProposal.safeParse(prop(v,null)).success).toBe(false);
   expect(creatorProposal.safeParse(prop("quoted",v)).success).toBe(false);
   expect(creatorRunPage.safeParse({runs:[],next_cursor:v}).success).toBe(false);
  }});
 it("keeps marks on a visible base, spacing marks and nulls",()=>{
  for(const v of ["Cafe\u0301 phase","\u0903","quoted"]) {
   expect(creatorProposal.safeParse(prop(v,null)).success).toBe(true);
   expect(creatorRunPage.safeParse({runs:[],next_cursor:v}).success).toBe(true);
  }
  expect(creatorRunPage.safeParse({runs:[],next_cursor:null}).success).toBe(true);
 });
});
