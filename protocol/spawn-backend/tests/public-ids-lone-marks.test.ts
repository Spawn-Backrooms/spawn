import { describe, expect, it } from "vitest";
import { publicAgent, publicRoom, publicTask } from "../../src/api/schemas";
const tsk={task_id:"t1",title:"T",output:"o",agent_id:"a1"};
const ag={agent_id:"a1",name:"A",backstory:"b",verified_mint_address:"m1",published_at:"2026-12-15",public_tasks:[tsk]};
const room={room_id:"r1",name:"R",description:"d",agents:[ag],tasks:[tsk]};
describe("public identifier lone combining marks",()=>{
 it("refuses lone-mark public identifiers, mint, timestamp or description",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(publicTask.safeParse({...tsk,task_id:v}).success).toBe(false);
   expect(publicTask.safeParse({...tsk,agent_id:v}).success).toBe(false);
   for(const f of ["verified_mint_address","published_at"] as const)
    expect(publicAgent.safeParse({...ag,[f]:v}).success).toBe(false);
   expect(publicAgent.safeParse({...ag,agent_id:v,public_tasks:[{...tsk,agent_id:v}]}).success).toBe(false);
   expect(publicRoom.safeParse({...room,room_id:v}).success).toBe(false);
   expect(publicRoom.safeParse({...room,description:v}).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(publicTask.safeParse({...tsk,task_id:v,agent_id:v}).success).toBe(true);
   expect(publicAgent.safeParse({...ag,agent_id:v,verified_mint_address:v,published_at:v,public_tasks:[{...tsk,agent_id:v}]}).success).toBe(true);
   expect(publicRoom.safeParse({...room,room_id:v,description:v,agents:[{...ag,agent_id:v,public_tasks:[{...tsk,agent_id:v}]}],tasks:[{...tsk,agent_id:v}]}).success).toBe(true);
  }});
});
