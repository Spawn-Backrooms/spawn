import { describe, expect, it } from "vitest";
import { run, runDiagnostics } from "../../src/api/schemas";
const base={run_id:"run_1",revision:1,state:"failed" as const,attempts:[{attempt_id:"a1",number:1,state:"failed",error_code:"boom"}],error:{code:"boom",message:"failed"},clarification:{clarification_id:"c1",question:"?"}};
const diag=(call_id:string)=>({calls:[{call_id,state:"reserved" as const,held_micro_usd:"0",spent_micro_usd:null,diagnostic:{version:1 as const,evidence_complete:true}}]});
describe("run failure lone combining marks",()=>{
 it("refuses lone-mark attempt state/error_code, error code/message, clarification and diagnostic call id",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(run.safeParse({...base,attempts:[{...base.attempts[0],state:v}]}).success).toBe(false);
   expect(run.safeParse({...base,attempts:[{...base.attempts[0],error_code:v}],error:{code:v,message:"failed"}}).success).toBe(false);
   expect(run.safeParse({...base,error:{code:"boom",message:v}}).success).toBe(false);
   expect(run.safeParse({...base,clarification:{clarification_id:v,question:"?"}}).success).toBe(false);
   expect(runDiagnostics.safeParse(diag(v)).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(run.safeParse({...base,attempts:[{attempt_id:"a1",number:1,state:v,error_code:v}],error:{code:v,message:v},clarification:{clarification_id:v,question:"?"}}).success).toBe(true);
   expect(runDiagnostics.safeParse(diag(v)).success).toBe(true);
  }});
});
