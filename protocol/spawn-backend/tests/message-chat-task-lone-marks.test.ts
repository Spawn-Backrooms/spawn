import { describe, expect, it } from "vitest";
import { chat, message, task } from "../../src/api/schemas";
const msg={message_id:"m1",role:"user" as const,text:"hi",created_at:"2026-12-15"};
const cht={chat_id:"chat_1",agent_id:"agent_1",messages:[],created_at:"2026-12-15"};
const tsk={task_id:"task_1",agent_id:"agent_1",brief:"b",visibility:"private" as const,run:{run_id:"run_1",revision:0,state:"queued" as const}};
describe("message/chat/task lone combining marks",()=>{
 it("refuses lone-mark identifiers and timestamps",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(message.safeParse({...msg,message_id:v}).success).toBe(false);
   expect(message.safeParse({...msg,created_at:v}).success).toBe(false);
   expect(chat.safeParse({...cht,chat_id:v}).success).toBe(false);
   expect(chat.safeParse({...cht,agent_id:v}).success).toBe(false);
   expect(chat.safeParse({...cht,created_at:v}).success).toBe(false);
   expect(task.safeParse({...tsk,task_id:v}).success).toBe(false);
   expect(task.safeParse({...tsk,agent_id:v}).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(message.safeParse({...msg,message_id:v,created_at:v}).success).toBe(true);
   expect(chat.safeParse({...cht,chat_id:v,agent_id:v,created_at:v}).success).toBe(true);
   expect(task.safeParse({...tsk,task_id:v,agent_id:v}).success).toBe(true);
  }});
});
