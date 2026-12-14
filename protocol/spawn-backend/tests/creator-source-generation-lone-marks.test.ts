import { describe, expect, it } from "vitest";
import { creatorGenerationNode, creatorLocalSource, creatorNodeState } from "../../src/api/creatorPipelineSchemas";
const src=(name:string)=>({source_id:"src1",name,fingerprint:null,bytes:null,duration_ms:null,mime_type:null});
const gen=(prompt:string)=>({node_id:"gen1",kind:"generate_video" as const,prompt,recipe_id:null,role_id:null,reference_artifact_id:null});
describe("creator source/generation/failed lone combining marks",()=>{
 it("refuses a source name, generation prompt or failed error of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]) {
   expect(creatorLocalSource.safeParse(src(v)).success).toBe(false);
   expect(creatorGenerationNode.safeParse(gen(v)).success).toBe(false);
   expect(creatorNodeState.safeParse({node_id:"n1",state:"failed",error:v}).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301 clip","\u0903","clip"]) {
   expect(creatorLocalSource.safeParse(src(v)).success).toBe(true);
   expect(creatorGenerationNode.safeParse(gen(v)).success).toBe(true);
   expect(creatorNodeState.safeParse({node_id:"n1",state:"failed",error:v}).success).toBe(true);
  }});
});
