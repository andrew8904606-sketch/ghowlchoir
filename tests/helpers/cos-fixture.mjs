// Isolated test process only. No alternate hosts or bypasses exist in production code.
import { mkdir, readFile, writeFile, unlink, appendFile } from "node:fs/promises";
import path from "node:path";
import COS from "cos-nodejs-sdk-v5";
import STS from "qcloud-cos-sts";
const host = "choir-fixture-1250000000.cos.ap-guangzhou.myqcloud.com";
const permanent = { id: "fixture-id", secret: "fixture-secret" }, temporary = { id: "fixture-temporary", secret: "fixture-temporary-secret" };
export function createCosFixture(directory) {
  return async function mock(input, init = {}) {
    const url = new URL(typeof input === "string" ? input : input.url || input), method = init.method || "GET";
    if (url.hostname !== host) throw Error("Unexpected fixture host");
    const cors = { "Access-Control-Allow-Origin": "http://127.0.0.1:4184", "Access-Control-Allow-Methods": "PUT,GET,HEAD,OPTIONS",
      "Access-Control-Allow-Headers": "content-type,x-cos-forbid-overwrite", "Access-Control-Expose-Headers": "ETag,Content-Length" };
    function response(body, status=200, headers={}) { return new Response(body,{status,headers:{...cors,...headers}}); }
    if (method === "OPTIONS") return response(null,204);
    const key = decodeURIComponent(url.pathname).slice(1), headers = new Headers(init.headers);
    const query = Object.fromEntries([...url.searchParams].filter(([k])=>!k.startsWith("q-")&&k!=="x-cos-security-token"));
    const selected={};for(const name of (url.searchParams.get("q-header-list")||"").split(";"))if(name)selected[name]=name==="host"?url.host:headers.get(name)||"";
    const credentials = url.searchParams.get("q-ak")===temporary.id?temporary:permanent;
    const expected=COS.getAuthorization({SecretId:credentials.id,SecretKey:credentials.secret,Method:method,Pathname:url.pathname,
      Query:query,Headers:selected,KeyTime:url.searchParams.get("q-key-time")});
    if(new URLSearchParams(expected).get("q-signature")!==url.searchParams.get("q-signature"))return response("invalid fixture signature",403);
    if(Number(url.searchParams.get("q-sign-time")?.split(";")[1])<Date.now()/1000)return response("expired",403);
    await mkdir(directory,{recursive:true});await appendFile(path.join(directory,"requests.jsonl"),JSON.stringify({method,key,bucketQuery:!key})+"\n");
    if(!key){
      if(url.searchParams.has("versioning"))return response("<VersioningConfiguration></VersioningConfiguration>");
      if(url.searchParams.has("acl"))return response("<AccessControlPolicy><Owner>private</Owner></AccessControlPolicy>");
      let fail="";try{fail=await readFile(path.join(directory,"root-error"),"utf8");}catch{}
      return response(null,fail?Number(fail):200);
    }
    if(!/^archives\/(?:incoming\/)?[a-f0-9-]{36}\.[a-z0-9]+$/.test(key))return response("outside fixture scope",403);
    const target=path.join(directory,key);
    if(method==="PUT"){
      if(headers.has("x-cos-copy-source")) {
        if(credentials!==permanent||headers.get("x-cos-forbid-overwrite")!=="true")return response("forbidden copy",403);
        const source=new URL('https://'+headers.get("x-cos-copy-source"));
        if(source.host!==host||!/^\/archives\/incoming\/[a-f0-9-]{36}\.[a-z0-9]+$/.test(source.pathname))return response("invalid copy source",403);
        let bytes;try{bytes=await readFile(path.join(directory,source.pathname.slice(1)));}catch{return response("source missing",404);}
        if(headers.get("x-cos-copy-source-if-match")!=='"fixture"')return response("source changed",412);
        await mkdir(path.dirname(target),{recursive:true});
        try{await writeFile(target,bytes,{flag:'wx'});}catch(e){if(e.code==='EEXIST')return response("exists",409);throw e;}
        return response('<CopyObjectResult><ETag>"fixture"</ETag></CopyObjectResult>');
      }
      if(credentials!==temporary||headers.get("x-cos-forbid-overwrite")!=="true")return response("forbidden",403);
      if(!key.startsWith('archives/incoming/'))return response("outside upload scope",403);
      let failure="";try{failure=await readFile(path.join(directory,"upload-error"),"utf8");}catch{}
      if(failure)return response("controlled upstream failure",Number(failure));
      const policy=JSON.parse(await readFile(path.join(directory,"grants",path.basename(key)+".json"),"utf8"));
      const body=Buffer.from(await new Response(init.body).arrayBuffer());
      if(body.length>policy.bytes)return response("excess bytes",403);
      await mkdir(path.dirname(target),{recursive:true});
      try{await writeFile(target,body,{flag:"wx"});}catch(e){if(e.code==="EEXIST")return response("existing object",409);throw e;}
      return response(null,200,{ETag:'"fixture"'});
    }
    if(credentials===temporary)return response("temporary scope denied",403);
    if(method==="DELETE"){
      let failure="";try{failure=await readFile(path.join(directory,"delete-error"),"utf8");}catch{}
      if(failure)return response(null,Number(failure));
      try{await unlink(target);}catch{}return response(null,204);
    }
    let failure="";try{failure=await readFile(path.join(directory,"download-error"),"utf8");}catch{}
    if(failure)return response(null,Number(failure));
    let body;try{body=await readFile(target);}catch{return response(null,404);}
    return response(method==="HEAD"?null:body,200,{"Content-Length":String(body.length),ETag:'"fixture"',
      "Content-Type":url.searchParams.get("response-content-type")||"application/octet-stream",
      "Content-Disposition":url.searchParams.get("response-content-disposition")||"attachment"});
  };
}
const directory=process.env.CHOIR_COS_FIXTURE;
if(directory&&process.env.NODE_ENV!=="production"){
  const original=globalThis.fetch,mock=createCosFixture(directory);
  globalThis.fetch=async(input,init)=>{
    const url=new URL(typeof input==="string"?input:input.url||input);
    if(url.hostname.endsWith(".myqcloud.com"))return mock(input,init);
    return original(input,init);
  };
  STS.getCredential=async options=>{
    const statement=options.policy.statement[0],key=statement.resource[0].split("/choir-fixture/")[1];
    if(statement.action.length!==1||statement.action[0]!=="name/cos:PutObject"||!/^archives\/incoming\/[a-f0-9-]{36}\.[a-z0-9]+$/.test(key))throw Error("Invalid fixture policy");
    await mkdir(path.join(directory,"grants"),{recursive:true});
    await writeFile(path.join(directory,"grants",path.basename(key)+".json"),JSON.stringify({bytes:statement.condition.numeric_less_than_equal["cos:content-length"]}));
    return{expiredTime:Math.floor(Date.now()/1000)+1800,credentials:{tmpSecretId:temporary.id,tmpSecretKey:temporary.secret,sessionToken:"fixture-session-token"}};
  };
}
