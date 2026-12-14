import { describe, expect, it } from "vitest";
import { comfyGraphInspection } from "../../src/api/contentWorkflowSchemas";
const base=(issue:any,limitations:string[])=>({inspection_version:"comfy-inspection-v1" as const,format:"comfy-api" as const,structurally_valid:true,execution_status:"not_admitted" as const,node_count:1,link_count:0,signature_snapshot:"sig-1",classes:[{class_type:"KSampler",node_count:1,dependency_status:"unverified" as const,output_count:1}],issues:[issue],limitations});
const ok={severity:"warning" as const,code:"missing-link",message:"Link 3 has no target."};
describe("comfy inspection issue/limitation lone combining marks",()=>{
 it("refuses an issue code, message or limitation of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]){
   expect(comfyGraphInspection.safeParse(base({...ok,code:v},["Offline only."])).success).toBe(false);
   expect(comfyGraphInspection.safeParse(base({...ok,message:v},["Offline only."])).success).toBe(false);
   expect(comfyGraphInspection.safeParse(base(ok,[v])).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301 link","\u0903","missing-link"])
   expect(comfyGraphInspection.safeParse(base({...ok,code:v,message:v},[v])).success).toBe(true);
 });});
