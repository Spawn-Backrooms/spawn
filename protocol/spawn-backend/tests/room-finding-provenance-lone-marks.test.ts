import { describe, expect, it } from "vitest";
import { artifact } from "../../src/api/roomSchemas";
const make=(file:string|null,task_id:string|null,run_id:string|null)=>({artifact_id:"art-1",room_id:"room-1",kind:"code_review" as const,title:"Review",content:{type:"code_review" as const,summary:"Review",verdict:"request_changes" as const,findings:[{severity:"warning" as const,file,line:12,message:"Check this."}]},status:"proposed" as const,revision:1,content_hash:`sha256:${"a".repeat(64)}`,provenance:{source:"model_generated" as const,task_id,run_id,workflow_id:null,agent_id:null,agent_version:null,context_ids:[],input_artifact_ids:[],execution_mode:"live" as const},created_at:"2026-12-15T00:00:00Z",updated_at:"2026-12-15T00:00:00Z"});
describe("room finding/provenance lone combining marks",()=>{
 it("refuses a finding file or provenance task/run of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]) {
   expect(artifact.safeParse(make(v,null,null)).success).toBe(false);
   expect(artifact.safeParse(make("src/app.ts",v,"run-1")).success).toBe(false);
   expect(artifact.safeParse(make("src/app.ts","task-1",v)).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301.ts","\u0915\u093e","src/app.ts"]) {
   expect(artifact.safeParse(make(v,"task-1","run-1")).success).toBe(true);
  }});
});
