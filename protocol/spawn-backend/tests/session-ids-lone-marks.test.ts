import { describe, expect, it } from "vitest";
import { session } from "../../src/api/schemas";
describe("session identifiers lone combining marks",()=>{
 it("refuses a project, owner or wallet id of only lone marks",()=>{
  for(const field of ["project_id","owner_id","wallet_public_key"] as const)
   for(const v of ["\u0301","\u20d0","\u0301\u20d0"])
    expect(session.safeParse({authenticated:true,project_id:"project-1",[field]:v}).success).toBe(false);
 });
 it("keeps marks on a visible base, spacing marks, null and omission",()=>{
  for(const v of ["Cafe\u0301-1","\u0903","project-1"])
   expect(session.safeParse({authenticated:true,project_id:v,owner_id:v,wallet_public_key:v}).success).toBe(true);
  expect(session.safeParse({authenticated:false,project_id:null}).success).toBe(true);
 });});
