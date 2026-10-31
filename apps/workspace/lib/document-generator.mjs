import { createDocumentTools } from "./document-tools.mjs";
import { DOCUMENT_SUMMARY_SYSTEM_PROMPT } from "./document-summary-prompt.mjs";
import { AccessError } from "./policy.mjs";
import { documentAgentPlan, unresolvedReadingIssues } from "./document-agent-plan.mjs";
const fail = code => { throw new AccessError(code, 503); };
function parseResult(content) {
  let value;
  try { value=JSON.parse(String(content).trim().replace(/^```(?:json)?\s*/,"").replace(/\s*```$/,"")); }
  catch { return null; }
  if (!value || typeof value.summary!=="string" || !value.summary.trim() || !Array.isArray(value.keywords) || value.keywords.length>12 ||
    !value.keywords.every(k=>typeof k==="string"&&k.trim()&&k.length<=200) || !Array.isArray(value.reading_issues) ||
    value.reading_issues.length>16 || !value.reading_issues.every(i=>typeof i==="string"&&i.length<=2000)) return null;
  return {summary:value.summary.trim(),keywords:[...new Set(value.keywords.map(k=>k.trim()))],reading_issues:value.reading_issues};
}
function toolArguments(raw) {
  const args=JSON.parse(raw);
  // Some compatible endpoints emit canonical integers as strings. Normalize
  // only schema-declared numeric fields; bounds remain enforced by the tools.
  if(args && typeof args==="object" && !Array.isArray(args)) {
    const number=value=>typeof value==="string"&&/^(0|[1-9][0-9]*)$/.test(value)&&Number.isSafeInteger(Number(value))?Number(value):value;
    for(const key of ["offset","limit","startRow","count"])if(key in args)args[key]=number(args[key]);
    if(Array.isArray(args.pages))args.pages=args.pages.map(number);
  }
  return args;
}
export async function generateDocumentMetadata({filename,source,document,model,budget,fits=()=>true,signal,maxRounds=32}) {
  const tools=createDocumentTools({filename,data:source,parsedDocument:document,copySource:false});
  const messages=[{role:"system",content:DOCUMENT_SUMMARY_SYSTEM_PROMPT+`\n建议加密存储预算${budget.suggestedBytes}字节，硬上限${budget.maxBytes}字节（包含元数据及加密封装）。优先减少套话、重复关键词和通用流程，绝不静默删掉节目单；无法容纳应说明问题。工具调用最多96次，修补最多2次。`},
    {role:"user",content:"请使用工具检查解析质量、读取完整文档，为本文件生成检索摘要、关键词和阅读问题。"}];
  let calls=0, corrections=0, promptTokens=0, completionTokens=0, inspected=false;
  try {
    const initial=await tools.initialize();
    if(!initial.quality.usable)fail("DOCUMENT_NO_READABLE_TEXT");
    // Replace this working-memory message in place instead of appending a full
    // inspection every round. Original text stays solely in tool observations.
    const memory={role:"system",content:""};messages.splice(1,0,memory);
    for(let round=0;round<maxRounds;round++) {
      signal?.throwIfAborted();
      if(JSON.stringify(messages).length>240000 || promptTokens>240000)fail("DOCUMENT_CONTEXT_LIMIT");
      const current=await tools.execute("inspect_document"),allRead=current.sections.every(s=>!s.characters||s.fullyRead);
      const plan=documentAgentPlan(current);
      memory.content="程序维护的任务计划与工作记忆："+JSON.stringify(plan);
      const available=tools.definitions.filter(tool=>{
        const name=tool.function.name;
        if(name==="reparse_document" && !plan.repairAvailable)return false;
        if(allRead)return name==="reparse_document";
        return name!=="inspect_document"||!inspected;
      });
      const {message,usage}=await model.complete({messages,tools:available,maxTokens:Math.min(12000,Math.max(1800,Math.ceil(budget.maxBytes/2))),signal});
      promptTokens+=usage.prompt_tokens||0;completionTokens+=usage.completion_tokens||0;
      const actions=message.tool_calls;
      if(actions && (!Array.isArray(actions)||actions.length>8))fail("DOCUMENT_MODEL_INVALID_OUTPUT");
      messages.push({role:"assistant",content:typeof message.content==="string"?message.content:null,...(actions?.length?{tool_calls:actions}:{})});
      if(actions?.length) {
        for(const action of actions) {
          if(++calls>96)fail("DOCUMENT_MODEL_LIMIT");
          if(typeof action.id!=="string" || typeof action.function?.name!=="string" || typeof action.function.arguments!=="string" || action.function.arguments.length>32768)fail("DOCUMENT_MODEL_INVALID_OUTPUT");
          let observation;
          try {
            if(!available.some(t=>t.function.name===action.function.name))observation={error:"DOCUMENT_TOOL_UNAVAILABLE",message:"已完成的读取无需重复。请选择仍可用的修补工具，或依据已读内容输出最终JSON。"};
            else {
              const args=toolArguments(action.function.arguments);
              // The initial extraction already used this full-document mode.
              if(action.function.name==="reparse_document" && (args.mode===initial.mode || args.mode==="structure")) {
                observation={error:"DOCUMENT_REPARSE_REDUNDANT",message:"相同模式不会修复缺失。仅疑似PDF阅读顺序错误时尝试其他模式；无法恢复的内容写入reading_issues。"};
              } else observation=await tools.execute(action.function.name,args);
              if(action.function.name==="inspect_document")inspected=true;
            }
          }
          catch(error) {observation={error:/^DOCUMENT_[A-Z_]+$/.test(error.code)?error.code:"DOCUMENT_TOOL_INPUT_INVALID"};}
          messages.push({role:"tool",tool_call_id:action.id,content:JSON.stringify(observation)});
        }
        continue;
      }
      const inspection=await tools.execute("inspect_document"), unread=inspection.sections.filter(s=>s.characters>0&&!s.fullyRead);
      const value=parseResult(message.content);
      if(value)value.reading_issues=[...new Set([...unresolvedReadingIssues(inspection),...value.reading_issues])].slice(0,16);
      const issue=unread.length?"DOCUMENT_READ_INCOMPLETE":!value?"DOCUMENT_MODEL_INVALID_OUTPUT":!fits(value)?"DOCUMENT_OUTPUT_BUDGET":null;
      if(issue) {
        if(++corrections>2)fail(issue);
        messages.push({role:"user",content:issue==="DOCUMENT_READ_INCOMPLETE"?`尚有${unread.length}个片段未完整读取，请继续读取，不能省略。`:
          issue==="DOCUMENT_OUTPUT_BUDGET"?"结果超过加密存储硬预算。请删除套话及重复描述，保留所有节目名称和核心事实；不能靠截断内容解决。":
          "输出格式不符合约定，请只返回合法JSON，确保summary非空、keywords最多12项且每项不超过200字、reading_issues为字符串数组。"});
        continue;
      }
      return {...value,usage:{promptTokens,completionTokens,rounds:round+1,toolCalls:calls,reparses:inspection.reparses}};
    }
    fail("DOCUMENT_MODEL_LIMIT");
  } finally {tools.dispose();messages.length=0;}
}
