import { describe, expect, it } from "vitest";
import { event, memory } from "../../src/api/schemas";
const ev={event_id:"e1",sequence:1,type:"created",actor_agent_id:null,data:{},created_at:"2026-12-15"};
const mem={memory_id:"mem_1",agent_id:"agent_1",scope:"room",visibility:"private" as const,text:"t",trust:"user_asserted" as const,provenance:[{kind:"chat",id:"p1"}]};
describe("event/memory lone combining marks",()=>{
 it("refuses lone-mark identifiers, type, scope and provenance kind",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(event.safeParse({...ev,event_id:v}).success).toBe(false);
   expect(event.safeParse({...ev,type:v}).success).toBe(false);
   expect(event.safeParse({...ev,created_at:v}).success).toBe(false);
   expect(memory.safeParse({...mem,memory_id:v}).success).toBe(false);
   expect(memory.safeParse({...mem,agent_id:v}).success).toBe(false);
   expect(memory.safeParse({...mem,scope:v}).success).toBe(false);
   expect(memory.safeParse({...mem,provenance:[{kind:v,id:"p1"}]}).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(event.safeParse({...ev,event_id:v,type:v,created_at:v}).success).toBe(true);
   expect(memory.safeParse({...mem,memory_id:v,agent_id:v,scope:v,provenance:[{kind:v,id:"p1"}]}).success).toBe(true);
  }});
});
