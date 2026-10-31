import test from "node:test";
import assert from "node:assert/strict";
import { documentAgentPlan } from "../apps/workspace/lib/document-agent-plan.mjs";
import { generateDocumentMetadata } from "../apps/workspace/lib/document-generator.mjs";
import { extractDocumentText } from "../apps/workspace/lib/document-text.mjs";
import { documentBudget } from "../apps/workspace/lib/document-budget.mjs";

test("plan bounds the pending directory and distinguishes returned content from understanding",()=>{
  const inspection={format:"docx",reparses:0,maxReparses:2,quality:{warnings:[]},sections:
    Array.from({length:100},(_,i)=>({id:`s${i}`,characters:10,fullyRead:i<2}))};
  const plan=documentAgentPlan(inspection);
  assert.equal(plan.remainingSections,98);
  assert.equal(plan.next.length,8);
  assert.equal(plan.coverage.read,2);
  assert.match(plan.repair,/无不同解析策略/);
  inspection.sections.forEach(s=>s.fullyRead=true);
  assert.equal(documentAgentPlan(inspection).phase,"review-and-finish");
});

test("PDF plan stops offering an already exhausted alternate parser",()=>{
  const inspection={format:"pdf",totalPages:3,reparses:1,maxReparses:2,quality:{warnings:[]},sections:[],repairAttempts:[{mode:"layout",pages:[]}]};
  assert.equal(documentAgentPlan(inspection).repairAvailable,false);
  inspection.repairAttempts=[{mode:"layout",pages:[2]}];
  assert.equal(documentAgentPlan(inspection).repairAvailable,true);
  inspection.repairAttempts=[{mode:"layout",pages:[1,2,3]}];
  assert.equal(documentAgentPlan(inspection).repairAvailable,false);
});

test("working memory updates without extra model calls and unresolved extraction damage survives final output",async()=>{
  const source=new TextEncoder().encode("日期10月29日，地点音乐厅。\uFFFD");
  const document=await extractDocumentText({filename:"test.txt",data:source});
  let calls=0;
  const model={async complete({messages,tools}){
    const memories=messages.filter(m=>m.content?.startsWith("程序维护的任务计划与工作记忆："));
    assert.equal(memories.length,1);
    const memory=JSON.parse(memories[0].content.split("：").slice(1).join("："));
    if(calls++===0){
      assert.equal(memory.phase,"read");
      assert(!tools.some(t=>t.function.name==="reparse_document"));
      return {message:{tool_calls:[{id:"read",type:"function",function:{name:"read_document",arguments:JSON.stringify({section:"all",limit:12000})}}]},usage:{}};
    }
    assert.equal(memory.phase,"review-and-finish");
    return {message:{content:JSON.stringify({summary:"10月29日在音乐厅。",keywords:["音乐厅"],reading_issues:[]})},usage:{}};
  }};
  const value=await generateDocumentMetadata({filename:"test.txt",source,document,model,budget:documentBudget(document.textBytes)});
  assert.equal(calls,2);
  assert.match(value.reading_issues.join(""),/替换字符/);
  assert(source.every(b=>b===0));
});
