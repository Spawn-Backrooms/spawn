import { describe, expect, it } from "vitest";
import { comfyGraphInspection } from "../../src/api/contentWorkflowSchemas";
const make=(o:any={})=>({inspection_version:"comfy-inspection-v1" as const,format:"comfy-api" as const,structurally_valid:true,execution_status:"not_admitted" as const,node_count:1,link_count:0,signature_snapshot:"sig-1",classes:[{class_type:"KSampler",node_count:1,dependency_status:"unverified" as const,output_count:1}],issues:[{severity:"warning" as const,code:"UNKNOWN_NODE_CLASS",node_id:"1",input:"seed",message:"Class has no reference signature."}],limitations:["Offline inspection only."],...o});
describe("comfyGraphInspection lone combining marks",()=>{
 it("refuses signature, class_type or issue input of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0"]) {
   expect(comfyGraphInspection.safeParse(make({signature_snapshot:v})).success).toBe(false);
   expect(comfyGraphInspection.safeParse(make({classes:[{class_type:v,node_count:1,dependency_status:"unverified",output_count:1}]})).success).toBe(false);
   expect(comfyGraphInspection.safeParse(make({issues:[{severity:"warning",code:"X",node_id:"1",input:v,message:"m"}]})).success).toBe(false);
  }});
 it("keeps marks on a visible base",()=>{
  expect(comfyGraphInspection.safeParse(make({signature_snapshot:"sig\u0301"})).success).toBe(true);
  expect(comfyGraphInspection.safeParse(make({classes:[{class_type:"KSampler\u0301",node_count:1,dependency_status:"unverified",output_count:1}]})).success).toBe(true);
 });
});
