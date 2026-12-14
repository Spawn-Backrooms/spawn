import { describe, expect, it } from "vitest";
import { chat, event, memory, message } from "../../src/api/schemas";
const msg={message_id:"m1",role:"user" as const,text:"hi"};
const cht={chat_id:"c1",agent_id:"a1",messages:[]};
const ev={event_id:"e1",sequence:0,type:"t",data:{}};
const mem={memory_id:"mem1",agent_id:"a1",scope:"s",visibility:"private" as const,text:"x",trust:"user_asserted" as const,provenance:[{kind:"k",id:"i1",run_id:"r1",attempt_id:"at1"}]};
describe("linked identifier lone combining marks",()=>{
 it("refuses lone-mark linked identifiers",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(message.safeParse({...msg,run_id:v}).success).toBe(false);
   expect(chat.safeParse({...cht,active_run_id:v}).success).toBe(false);
   for(const f of ["actor_agent_id","run_id","attempt_id"] as const)
    expect(event.safeParse({...ev,[f]:v}).success).toBe(false);
   for(const f of ["id","run_id","attempt_id"] as const)
    expect(memory.safeParse({...mem,provenance:[{...mem.provenance[0],[f]:v}]}).success).toBe(false);
  }});
 it("keeps marks on a visible base, spacing marks and null links",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(message.safeParse({...msg,run_id:v}).success).toBe(true);
   expect(chat.safeParse({...cht,active_run_id:v}).success).toBe(true);
   expect(event.safeParse({...ev,actor_agent_id:v,run_id:v,attempt_id:v}).success).toBe(true);
   expect(memory.safeParse({...mem,provenance:[{kind:"k",id:v,run_id:v,attempt_id:v}]}).success).toBe(true);
  }
  expect(message.safeParse({...msg,run_id:null}).success).toBe(true);
  expect(chat.safeParse({...cht,active_run_id:null}).success).toBe(true);
 });
});
