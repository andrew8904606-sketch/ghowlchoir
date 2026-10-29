import {readFile,writeFile,mkdtemp,rm,mkdir} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import ts from "typescript";
export async function importAgent(name) {
  const root=process.cwd();await mkdir(path.join(root,".qa"),{recursive:true});
  const directory=await mkdtemp(path.join(root,".qa/agent-"));
  try {
    let source=await readFile(path.join(root,"apps/workspace/agents",name,"index.ts"),"utf8");
    source=source.replace(/from "(\.\.\/\.\.\/lib\/[^\"]+)"/g,(_,ref)=>{
      let file=path.resolve(root,"apps/workspace/agents",name,ref);if(!path.extname(file))file+=".ts";
      return "from "+JSON.stringify(pathToFileURL(file).href);
    });
    const file=path.join(directory,"handler.mjs");
    await writeFile(file,ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
    return await import(pathToFileURL(file).href);
  }finally{await rm(directory,{recursive:true,force:true});}
}
