import { describe, expect, it } from "vitest";
import { contentWorkflowCatalog } from "../../src/api/contentWorkflowSchemas";
const cat=(o:any={})=>({catalog_version:"content-workflows-v1" as const,checked_at:"2026-12-15",native_presets:["preset"],providers:[{id:"p1",name:"Provider",delivery:"hosted" as const,status:"learning_only" as const,summary:"Summary",sources:[{label:"Docs",url:"https://example.com"}]}],modules:[{id:"m1",title:"Module",deliverable:"Thing",acceptance:"Works",status:"not_evaluated" as const}],...o});
describe("content workflow catalog lone combining marks",()=>{
 it("refuses lone-mark preset, provider or module text",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(contentWorkflowCatalog.safeParse(cat({native_presets:[v]})).success).toBe(false);
   const c:any=cat(); c.providers[0].name=v; expect(contentWorkflowCatalog.safeParse(c).success).toBe(false);
   const c2:any=cat(); c2.providers[0].sources[0].label=v; expect(contentWorkflowCatalog.safeParse(c2).success).toBe(false);
   const c3:any=cat(); c3.modules[0].title=v; expect(contentWorkflowCatalog.safeParse(c3).success).toBe(false);
   const c4:any=cat(); c4.modules[0].acceptance=v; expect(contentWorkflowCatalog.safeParse(c4).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   const c:any=cat({native_presets:[v]}); c.providers[0].name=v; c.modules[0].title=v;
   expect(contentWorkflowCatalog.safeParse(c).success).toBe(true);
  }});
});
