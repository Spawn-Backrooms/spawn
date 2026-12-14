import { describe, expect, it } from "vitest";
import { contentWorkflowEvaluateCommand, contentWorkflowSaveCommand } from "../../src/api/contentWorkflowSchemas";
const scores={brief_adherence:3,visual_quality:3,continuity:3,technical_delivery:3,reusability:3};
const save=(o:any={})=>({source_run_id:"run1",expected_run_revision:1,expected_room_revision:1,name:"Flow",summary:"s",tags:["a"],...o});
const ev=(notes:string)=>({workflow_id:"w1",creator_run_id:"r1",expected_run_revision:1,expected_room_revision:1,rubric_version:"content-quality-v1" as const,scores,notes});
describe("content workflow save/evaluate lone combining marks",()=>{
 it("refuses lone-mark save name, tag or evaluation notes",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(contentWorkflowSaveCommand.safeParse(save({name:v})).success).toBe(false);
   expect(contentWorkflowSaveCommand.safeParse(save({tags:[v]})).success).toBe(false);
   expect(contentWorkflowEvaluateCommand.safeParse(ev(v)).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(contentWorkflowSaveCommand.safeParse(save({name:v,tags:[v]})).success).toBe(true);
   expect(contentWorkflowEvaluateCommand.safeParse(ev(v)).success).toBe(true);
  }});
});
