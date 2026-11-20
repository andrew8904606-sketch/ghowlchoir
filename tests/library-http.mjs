import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile, unlink, rename } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createStore } from "../apps/workspace/lib/store.mjs";
import { createIdentity } from "../apps/workspace/lib/identity.mjs";
import { createRepository } from "../apps/workspace/lib/repository.mjs";
import { createCosFixture } from "./helpers/cos-fixture.mjs";
import { largeTextPdf } from "./helpers/large-text-pdf.mjs";
import { fixtureDocumentModel, fixtureScoreIdentity, fixtureScoreLyrics } from "./helpers/document-model.mjs";
import { createDocumentGeneration } from "../apps/workspace/lib/document-generation.mjs";
import { readMakersChunk } from "../apps/workspace/lib/makers-agent.mjs";
import {ZipWriter,Uint8ArrayWriter,TextReader} from "@zip.js/zip.js/lib/zip-core-native.js";
const root = process.cwd(), base = "http://127.0.0.1:4184";
await mkdir(".qa/screenshots", { recursive: true });
const fixture = await mkdtemp(path.join(root, ".qa/library-http-"));
const env = { ...process.env, NODE_ENV: "development", CHOIR_TEST_BUILD: "1", NEXT_TELEMETRY_DISABLED: "1",
  CHOIR_STORAGE: "local", CHOIR_LOCAL_DATA: path.join(fixture, "index"), LOCAL_REVIEW: "false",
  BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: "local-integration-only-secret-01234567890123456789",
  COS_BUCKET: "choir-fixture-1250000000", COS_REGION: "ap-guangzhou", COS_SECRET_ID: "fixture-id", COS_SECRET_KEY: "fixture-secret",
  CHOIR_AGENT_CHANNEL_PROBE: "1",
  CHOIR_BATCH_GENERATION_CONCURRENCY: "8",
  DASHSCOPE_API_KEY: "isolated-fixture-no-provider-network",
  CHOIR_COS_FIXTURE: path.join(fixture, "cos"), MAKERS_PROJECT_ID: "", MAKERS_API_TOKEN: "",
  NODE_OPTIONS: `--import=${pathToFileURL(path.join(root, "tests/helpers/cos-fixture.mjs"))}` };
await mkdir(env.CHOIR_COS_FIXTURE, { recursive: true });
const cosFetch = createCosFixture(env.CHOIR_COS_FIXTURE);
const store = createStore(env), repo = createRepository(store), identity = createIdentity(store);
const enrollment = await identity.provision({ email: "test@example.test", username: "librarytest", name: "资料测试团干", password: "Test-password-928!", department: "operations", validUntil: "2099-01-01", admin: true });
const server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", "4184"], { cwd: path.join(root, "apps/workspace"), env, stdio: ["ignore", "pipe", "pipe"] });
let logs = "", browser;
server.stdout.on("data", chunk => logs += chunk); server.stderr.on("data", chunk => logs += chunk);
try {
  let ready = false;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + "/login")).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 500)); }
  assert(ready, logs.slice(-3000));
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : undefined) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  let generationModelFailure=false,generationUnavailable=false;
  const scoreSearchRequests=[];
  let batchGate=null,batchActive=0,batchPeak=0;
  const protocolModel=fixtureDocumentModel({onFinal:async()=>{if(batchGate){batchActive++;batchPeak=Math.max(batchPeak,batchActive);await batchGate;batchActive--;}}});
  const generationService=createDocumentGeneration({store,repo,readStoredSource:async(actor,resource)=>new Uint8Array(await readFile(path.join(env.CHOIR_COS_FIXTURE,resource.storageKey))),model:{model:protocolModel.model,async complete(input){
    if(generationModelFailure){generationModelFailure=false;throw Object.assign(new Error("controlled provider failure"),{code:"DOCUMENT_MODEL_RATE_LIMIT",status:503});}
    return protocolModel.complete(input);
  },async search({messages}){scoreSearchRequests.push(messages);if(messages[0].content.includes('本轮只确认作品'))return fixtureScoreIdentity();return fixtureScoreLyrics();}}});
  await context.route(base+"/document-generation?**",async route=>{
    try {
      if(generationUnavailable){generationUnavailable=false;await route.fulfill({status:503,json:{code:"SERVICE_UNAVAILABLE",requestId:"12345678-1234-4234-8234-123456789abc"}});return;}
      const request=route.request(),url=new URL(request.url()),version=url.searchParams.get("version"),id=url.searchParams.get("id"),action=url.searchParams.get("action");
      const headers=await request.allHeaders();
      const token=/choir-session=([^;]+)/.exec(headers.cookie||"")?.[1];
      const actor=await identity.session(token),reauthorize=()=>identity.session(token);
      let result;
      if(action==="refresh")result=await generationService.refreshStored(actor,{version},reauthorize);
      else if(action==="start")result=await generationService.start(actor,{version,conversation:request.headers()["makers-conversation-id"],...JSON.parse(request.postData()||'{}')},reauthorize);
      else if(action==="chunk")result=await generationService.receive(actor,{version,id,index:Number(url.searchParams.get("index")),data:await readMakersChunk(new Request(request.url(),{method:"POST",headers,body:request.postDataBuffer()}))});
      else result=await generationService.finish(actor,{version,id},reauthorize);
      await route.fulfill({json:result});
    }catch(error){await route.fulfill({status:error.status||503,json:{code:error.code||"TEST_GENERATION_ERROR"}});}
  });
  await context.route("https://choir-fixture-1250000000.cos.ap-guangzhou.myqcloud.com/**", async route => {
    const request = route.request();
    const response = await cosFetch(request.url(), { method: request.method(), headers: request.headers(), body: request.postDataBuffer() || undefined });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  async function authorizeAndSend(filename, bytes) {
    const start = await context.request.post(base + "/api/admin/uploads", { headers: { Origin: base }, data: { filename, bytes: bytes.length } });
    assert.equal(start.status(), 200);
    const ticket = await start.json();
    const put = await cosFetch(ticket.url, { method: "PUT", headers: ticket.headers, body: bytes });
    assert.equal(put.status, 200);
    return ticket;
  }
  const page = await context.newPage(), errors = [], uploadBodies = [];
  page.on("request", request => { if (request.url().includes("/api/admin/uploads") && request.method() === "POST") uploadBodies.push(request.postDataBuffer()?.length || 0); });
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(base + "/login");
  await page.getByLabel("账号或邮箱", { exact: true }).fill("librarytest"); await page.getByLabel("密码", { exact: true }).fill("Test-password-928!");
  await page.getByRole("button", { name: "登录工作区 →" }).click(); await page.waitForURL(base + "/");
  await page.goto(base + "/admin/resources");
  const payload = Buffer.from(largeTextPdf());
  await page.getByLabel("选择文件", { exact: true }).setInputFiles({ name: "Never Enough.pdf", mimeType: "application/pdf", buffer: payload });
  assert.equal(await page.getByLabel("文件名称", { exact: true }).inputValue(), "Never Enough");
  await page.getByRole("button", { name: "上传", exact: true }).click();
  await page.getByText("上传完成", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByText("摘要与关键词已生成并保存。", { exact: true }).waitFor();
  await page.getByRole("link", { name: "独立解析验证 →" }).waitFor();
  await page.screenshot({ path: ".qa/screenshots/upload-processing-status.png", fullPage: true });
  let index = await repo.list(), row = index.find(r => r.status === "published");
  assert(row); assert.deepEqual(row.keywords, ["CHANNEL-731"]); assert.equal(row.bytes, payload.length);
  await page.getByRole("link", { name: "查看这份资料" }).click();
  await page.getByRole("button", { name: "修改关键词 CHANNEL-731", exact: true }).waitFor();
  await page.getByRole("heading", { name: "文件描述", exact: true }).waitFor();
  await page.getByRole('button',{name:'编辑摘要',exact:true}).click();
  await page.getByLabel('摘要内容',{exact:true}).fill('人工修订的文件描述\n活动时间10月29日。');
  await page.getByRole('button',{name:'保存摘要',exact:true}).click();
  await page.getByRole('button',{name:'编辑摘要',exact:true}).waitFor();
  await page.getByText('人工修订的文件描述',{exact:false}).first().waitFor();
  await page.reload();await page.getByRole('button',{name:'编辑摘要',exact:true}).waitFor();
  assert.equal((await repo.get(row.id)).summary,'人工修订的文件描述\n活动时间10月29日。');
  await page.goto(base+'/library/'+row.id);
  await page.getByRole('button',{name:'编辑摘要',exact:true}).click();
  await page.getByLabel('摘要内容',{exact:true}).fill('从文件详情页修改摘要。');
  await page.getByRole('button',{name:'保存摘要',exact:true}).click();
  await page.getByRole('button',{name:'编辑摘要',exact:true}).waitFor();
  await page.goto(base+'/library?file='+row.id);

  assert.equal(await page.getByLabel("文件处理状态",{exact:true}).count(),0);
  assert.equal(await page.getByRole("link",{name:"独立解析验证 →"}).count(),0);
  assert.equal(await store.get("document-jobs/"+row.documentVersion),null);
  assert.equal(Object.hasOwn(await store.get("resources/"+row.id),"generationInitial"),false);
  await page.getByRole("button", { name: "新增检索关键词" }).click();
  await page.getByLabel("关键词", { exact: true }).fill("音乐剧"); await page.getByRole("button", { name: "确定", exact: true }).click();
  await page.getByRole("button", { name: "修改关键词 音乐剧", exact: true }).waitFor();
  await page.getByRole("button", { name: "修改关键词 音乐剧", exact: true }).click(); await page.getByLabel("关键词", { exact: true }).fill("音乐剧改编");
  await page.getByRole("button", { name: "确定", exact: true }).click(); await page.getByRole("button", { name: "修改关键词 音乐剧改编", exact: true }).waitFor();
  await page.getByRole("button", { name: "新增检索关键词" }).click(); await page.getByLabel("关键词", { exact: true }).fill("Never Enough"); await page.getByRole("button", { name: "确定", exact: true }).click(); await page.getByRole("button", { name: "修改关键词 Never Enough", exact: true }).waitFor();
  await page.getByLabel("搜索资料", { exact: true }).fill("Never Enough,Never Enough，音乐剧");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await page.locator(".file-hits").first().waitFor();
  assert.equal(await page.locator(".library-row").count(), 1); assert.match(await page.locator(".file-hits").innerText(), /命中 2 个线索/);
  const downloadEvent = page.waitForEvent("download"); await page.getByRole("button", { name: "下载 ↓", exact: true }).click();
  const download = await downloadEvent; assert.equal(download.suggestedFilename(), "Never Enough.pdf");
  assert.deepEqual(await readFile(await download.path()), payload);
  await page.screenshot({ path: ".qa/screenshots/library-desktop.png", fullPage: true });
  await page.reload(); await page.getByRole("button", { name: "删除关键词 音乐剧改编", exact: true }).waitFor();
  await page.getByRole("button", { name: "删除关键词 音乐剧改编", exact: true }).click(); await page.getByRole("button", { name: "修改关键词 音乐剧改编", exact: true }).waitFor({ state: "detached" });
  assert.deepEqual((await createRepository(createStore(env)).get(row.id)).keywords, ["CHANNEL-731", "Never Enough"]);
  // Conflict detection happens before the upstream PUT, and overwrite preserves manual keywords.
  await store.put("resources/" + row.id, { ...await store.get("resources/" + row.id), department: "private", allowedUsers: [enrollment.id] });
  await page.goto(base + "/admin/resources");
  const replacement = Buffer.from("%PDF-1.7\nReplacement");
  await page.getByLabel("选择文件", { exact: true }).setInputFiles({ name: "Never Enough.pdf", mimeType: "application/pdf", buffer: replacement });
  await page.getByRole("button", { name: "上传", exact: true }).click(); await page.getByRole("button", { name: "覆盖原文件", exact: true }).waitFor();
  assert.equal((await readFile(path.join(env.CHOIR_COS_FIXTURE, "requests.jsonl"), "utf8")).split("\n").filter(s => s.includes('"PUT"') && s.includes('archives/incoming/')).length, 1);
  await page.getByRole("button", { name: "覆盖原文件", exact: true }).click(); await page.getByText("上传完成", { exact: true }).waitFor();
  await page.getByText("自动整理未完成，原件已保留。", { exact: true }).waitFor();
  const overwritten = await repo.get(row.id); assert.deepEqual(overwritten.keywords, ["Never Enough"]); assert.notEqual(overwritten.storageKey, row.storageKey);
  assert.equal(overwritten.department, "private"); assert.deepEqual(overwritten.allowedUsers, [enrollment.id]);
  await identity.provision({ email: "other@example.test", username: "libraryother", name: "Other", password: "Other-password-928!", department: "media", validUntil: "2099-01-01" });
  const otherToken = await identity.login("libraryother", "Other-password-928!");
  const otherHeaders = { Cookie: `choir-session=${otherToken}`, Origin: base };
  assert.equal((await context.request.get(base + `/api/resources/${row.id}/download`, { headers: otherHeaders })).status(), 404);
  assert.equal((await context.request.patch(base + `/api/resources/${row.id}/keywords`, { headers: otherHeaders, data: { value: "blocked" } })).status(), 404);
  assert.equal((await context.request.patch(base+`/api/resources/${row.id}/summary`,{headers:otherHeaders,data:{summary:'blocked',revision:overwritten.summaryRevision}})).status(),404);
  assert.equal((await context.request.patch(base+`/api/resources/${row.id}/summary`,{headers:{Origin:'https://evil.test'},data:{summary:'blocked',revision:overwritten.summaryRevision}})).status(),403);
  // Published originals never receive browser PUT grants, so old copies can be removed immediately.
  await assert.rejects(readFile(path.join(env.CHOIR_COS_FIXTURE, row.storageKey)), {code:'ENOENT'});
  // The application API receives JSON only, never an original body.
  assert(uploadBodies.length >= 4); assert(uploadBodies.every(bytes => bytes < 16384));
  const rawBody = await context.request.post(base + "/api/admin/uploads", { headers: { Origin: base, "Content-Type": "application/octet-stream" }, data: Buffer.from("file") });
  assert.equal(rawBody.status(), 400);
  // Publication failure retains the pending operation and original until its grant expires.
  const indexTicket = await authorizeAndSend("索引失败.mid", Buffer.from("midi"));
  const auditDirectory = path.join(env.CHOIR_LOCAL_DATA, "audit");
  await rename(auditDirectory, auditDirectory + "-preserved"); await writeFile(auditDirectory, "controlled index write failure");
  try {
    const indexFailure = await context.request.post(base + "/api/admin/uploads", { headers: { Origin: base }, data: { uploadId: indexTicket.uploadId } });
    assert.equal(indexFailure.status(), 503);
    const pending = await store.get("operations/" + indexTicket.uploadId);
    assert.equal(pending.phase, "result-unconfirmed"); assert(await readFile(path.join(env.CHOIR_COS_FIXTURE, pending.storageKey)));
    assert.equal((await repo.get(pending.resourceId)).status, "draft");
  } finally { await unlink(auditDirectory); await rename(auditDirectory + "-preserved", auditDirectory); }
  await page.goto(base + "/library");
  await writeFile(path.join(env.CHOIR_COS_FIXTURE, "download-error"), "429");
  await page.getByRole("button", { name: "下载 ↓", exact: true }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "原件存储访问频繁" }).waitFor(); await page.getByRole("button", { name: "知道了" }).click();
  await unlink(path.join(env.CHOIR_COS_FIXTURE, "download-error"));
  assert.equal((await repo.get(row.id)).status, "published");
  // Deletion confirmation, upstream failure recovery, CSRF and final source removal.
  const deleteTicket=await authorizeAndSend('删除测试.pdf',Buffer.from('%PDF-1.7\nDelete fixture'));
  const completed=await context.request.post(base+'/api/admin/uploads',{headers:{Origin:base},data:{uploadId:deleteTicket.uploadId}});
  assert.equal(completed.status(),201);const deletedId=(await completed.json()).id,deleteRow=await repo.get(deletedId);
  assert.equal((await context.request.delete(base+'/api/admin/resources',{headers:{Origin:'https://evil.test'},data:{id:deletedId,revision:deleteRow.updated}})).status(),403);
  assert.equal((await context.request.delete(base+'/api/admin/resources',{headers:otherHeaders,data:{id:row.id,revision:overwritten.updated}})).status(),404);
  await page.goto(base+'/library');
  await page.getByLabel('更多操作 删除测试.pdf',{exact:true}).click();await page.getByRole('button',{name:'删除文件 删除测试.pdf',exact:true}).click();
  await page.screenshot({path:'.qa/screenshots/file-delete-confirmation.png'});
  await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();
  assert(await repo.get(deletedId));
  await writeFile(path.join(env.CHOIR_COS_FIXTURE,'delete-error'),'403');
  await page.getByLabel('更多操作 删除测试.pdf',{exact:true}).click();await page.getByRole('button',{name:'删除文件 删除测试.pdf',exact:true}).click();await page.getByRole('button',{name:'确认删除',exact:true}).click();
  await page.getByRole('dialog').getByRole('heading',{name:'原件存储未允许访问',exact:true}).waitFor();
  assert.equal((await repo.get(deletedId)).status,'published');assert(await readFile(path.join(env.CHOIR_COS_FIXTURE,deleteRow.storageKey)));
  await page.getByRole('button',{name:'知道了',exact:true}).click();await unlink(path.join(env.CHOIR_COS_FIXTURE,'delete-error'));
  await page.getByLabel('更多操作 删除测试.pdf',{exact:true}).click();await page.getByRole('button',{name:'删除文件 删除测试.pdf',exact:true}).click();await page.getByRole('button',{name:'确认删除',exact:true}).click();
  await page.locator('.library-row').filter({hasText:'删除测试.pdf'}).waitFor({state:'detached'});
  assert.equal(await repo.get(deletedId),null);await assert.rejects(readFile(path.join(env.CHOIR_COS_FIXTURE,deleteRow.storageKey)),{code:'ENOENT'});
  assert.equal((await context.request.get(base+`/api/resources/${deletedId}/download?authorize=1`)).status(),404);
  const noRepublish=await context.request.post(base+'/api/admin/uploads',{headers:{Origin:base},data:{uploadId:deleteTicket.uploadId}});
  assert.equal(noRepublish.status(),409);assert.equal(await repo.get(deletedId),null);
  const replay=await cosFetch(deleteTicket.url,{method:'PUT',headers:deleteTicket.headers,body:Buffer.from('%PDF-1.7\nDelete fixture')});
  assert.equal(replay.status,200); // A still-valid grant can recreate only its incoming object.
  await assert.rejects(readFile(path.join(env.CHOIR_COS_FIXTURE,deleteRow.storageKey)),{code:'ENOENT'});
  const changedTarget=new URL(deleteTicket.url);changedTarget.pathname='/'+deleteRow.storageKey;
  assert.equal((await cosFetch(changedTarget.toString(),{method:'PUT',headers:deleteTicket.headers,body:Buffer.from('blocked')})).status,403);
  await unlink(path.join(env.CHOIR_COS_FIXTURE,new URL(deleteTicket.url).pathname.slice(1)));
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `overflow ${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole("button", { name: "查看详情 Never Enough.pdf", exact:true }).click();
  await page.screenshot({ path: ".qa/screenshots/library-mobile.png", fullPage: true });
  const csrf = await context.request.patch(base + `/api/resources/${row.id}/keywords`, { headers: { Origin: "https://evil.test" }, data: { value: "blocked" } }); assert.equal(csrf.status(), 403);
  assert.equal((await context.request.get(base + `/api/resources/${row.id}/preview`)).status(), 403);
  // Root misconfiguration and HEAD probes must never delete a valid index.
  await writeFile(path.join(env.CHOIR_COS_FIXTURE, "download-error"), "404");
  await writeFile(path.join(env.CHOIR_COS_FIXTURE, "root-error"), "404");
  const rootMissing = await context.request.get(base + `/api/resources/${row.id}/download`);
  assert.equal((await rootMissing.json()).code, "COS_BUCKET_NOT_FOUND");
  assert.equal((await repo.get(row.id)).status, "published");
  assert.equal((await context.request.head(base + `/api/resources/${row.id}/download`)).status(), 404);
  assert.equal((await repo.get(row.id)).status, "published");
  await unlink(path.join(env.CHOIR_COS_FIXTURE, "download-error")); await unlink(path.join(env.CHOIR_COS_FIXTURE, "root-error"));
  await unlink(path.join(env.CHOIR_COS_FIXTURE, overwritten.storageKey));
  await page.getByRole("button", { name: "下载 ↓", exact: true }).click(); await page.getByRole("dialog").getByRole("heading", { name: "原文件不存在", exact: true }).waitFor();
  assert.equal(await repo.get(row.id), null);
  await page.getByRole("button", { name: "知道了", exact: true }).click();
  // A provider failure and a wrong-file retry must preserve the source, then recover.
  generationModelFailure=true;
  generationUnavailable=true;
  const retrySource=Buffer.from("CHANNEL-731，排练时间10月29日。"),retryFile={name:"重试验证.txt",mimeType:"text/plain",buffer:retrySource};
  await page.goto(base+"/admin/resources");
  await page.getByLabel("选择文件",{exact:true}).setInputFiles(retryFile);
  await page.getByRole("button",{name:"上传",exact:true}).click();
  await page.getByText("自动整理未能启动，原件已保存。",{exact:true}).waitFor();
  await page.getByRole("alert").getByText("自动整理服务暂时不可用",{exact:false}).waitFor();
  await page.getByText("查看问题详情",{exact:true}).click();
  await page.getByText("问题编号：12345678-1234-4234-8234-123456789abc",{exact:true}).waitFor();
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
  assert.equal(await page.locator(".workspace-shell").count(),1);
  await page.getByLabel("文件处理状态",{exact:true}).screenshot({path:".qa/screenshots/generation-start-failed-desktop.png"});
  const fileBox=await page.getByLabel("选择原件以重试",{exact:true}).boundingBox(),retryBox=await page.getByRole("button",{name:"重新解析并生成",exact:true}).boundingBox();
  assert(retryBox.y>=fileBox.y+fileBox.height,"retry button should be below the file input");
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.getByLabel("文件处理状态",{exact:true}).screenshot({path:".qa/screenshots/generation-start-failed-mobile.png"});
  await page.getByLabel("选择原件以重试",{exact:true}).setInputFiles(retryFile);
  await page.getByRole("button",{name:"重新解析并生成",exact:true}).click();
  await page.getByText("自动整理未完成，原件已保留。",{exact:true}).waitFor();
  await page.getByRole("alert").getByText("百炼请求受到限流",{exact:false}).waitFor();
  await page.getByLabel("选择原件以重试",{exact:true}).setInputFiles({...retryFile,buffer:Buffer.alloc(retrySource.length,65)});
  await page.getByRole("button",{name:"重新解析并生成",exact:true}).click();
  await page.getByRole("alert").getByText("所选文件与已保存的原件不一致",{exact:false}).waitFor();
  await page.getByLabel("选择原件以重试",{exact:true}).setInputFiles(retryFile);
  await page.getByRole("button",{name:"重新解析并生成",exact:true}).click();
  await page.getByText("摘要与关键词已生成并保存。",{exact:true}).waitFor();
  await page.getByRole("link",{name:"查看这份资料",exact:true}).click();
  await page.getByRole("button",{name:"修改关键词 CHANNEL-731",exact:true}).waitFor();
  // Score uploads use filename-only search, with no source chunk or extraction.
  const generationActions=[];
  const watch=request=>{if(request.url().includes('/document-generation?'))generationActions.push(new URL(request.url()).searchParams.get('action'));};
  page.on('request',watch);
  await page.goto(base+'/admin/resources');
  await page.getByLabel('选择文件',{exact:true}).setInputFiles({name:'联网曲谱.png',mimeType:'image/png',buffer:Buffer.from('not-an-image-no-parser-needed')});
  await page.getByLabel('文件类型',{exact:true}).selectOption('score');
  await page.getByLabel('原文曲名',{exact:true}).fill('ほらね、');
  await page.getByLabel('作者线索',{exact:true}).fill('松下耕');
  const confirmTitle=page.getByRole('checkbox',{name:'我已核对，原文曲名对应本次上传的曲谱',exact:true});
  await confirmTitle.check();
  await page.getByLabel('原文曲名',{exact:true}).fill('ほらね');assert.equal(await confirmTitle.isChecked(),false);
  await page.getByLabel('原文曲名',{exact:true}).fill('ほらね、');await confirmTitle.check();
  await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'.qa/screenshots/score-original-name-mobile.png',fullPage:true});

  await page.getByRole('button',{name:'上传',exact:true}).click();
  await page.getByText('曲谱检索结果已保存，请核对歌词来源。',{exact:true}).waitFor();
  assert.deepEqual(generationActions,['start','finish']);page.off('request',watch);
  const score=(await repo.list()).find(item=>item.filename==='联网曲谱.png');assert.equal(score.category,'score');assert.equal(score.summaryReviewRequired,true);
  assert.equal(score.scoreSearch.originalTitle,'ほらね、');assert.equal(scoreSearchRequests.length,1);
  assert(JSON.stringify(scoreSearchRequests[0]).includes('ほらね、'));assert(JSON.stringify(scoreSearchRequests[0]).includes('松下耕'));
  await page.getByRole('link',{name:'查看这份资料',exact:true}).click();
  await page.getByText('需要人工复核：词曲作者与歌词来自联网搜索，未核对上传曲谱。',{exact:true}).waitFor();
  await page.getByRole('link',{name:'原文歌词出处',exact:true}).waitFor();
  await page.getByRole('button',{name:'补充线索并重新检索',exact:true}).click();
  await page.getByLabel('重新检索曲名',{exact:true}).fill('ほらね、');
  await page.getByRole('checkbox',{name:'这是曲谱上的原文曲名，直接检索歌词',exact:true}).check();
  await page.getByRole('button',{name:'开始检索',exact:true}).click();
  await page.getByText('检索结果已更新；如手动修改过摘要，手动内容已保留。',{exact:true}).waitFor();
  assert.equal(scoreSearchRequests.length,2);
  await page.screenshot({path:'.qa/screenshots/score-sources-mobile.png',fullPage:true});
  await page.getByRole('button',{name:'编辑摘要',exact:true}).click();
  await page.getByLabel('摘要内容',{exact:true}).fill('人工纠正的歌词\n保留原文换行');
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'.qa/screenshots/summary-edit-mobile.png',fullPage:true});
  await page.getByRole('button',{name:'保存摘要',exact:true}).click();await page.getByRole('button',{name:'编辑摘要',exact:true}).waitFor();
  await page.reload();assert.equal((await repo.get(score.id)).summary,'人工纠正的歌词\n保留原文换行');
  assert.equal((await repo.get(score.id)).summaryReviewRequired,true);
  assert.equal(await store.get('document-jobs/'+score.documentVersion),null);
  await page.getByRole('button',{name:'补充线索并重新检索',exact:true}).click();
  await page.getByRole('button',{name:'开始检索',exact:true}).click();
  await page.getByText('检索结果已更新；如手动修改过摘要，手动内容已保留。',{exact:true}).waitFor();
  assert.equal((await repo.get(score.id)).summary,'人工纠正的歌词\n保留原文换行');
  // ZIP entries are expanded lazily through the same uploader and generator.
  const zipWriter=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
  for(const [path,content] of [['年度/策划/压缩说明.txt','CHANNEL-731 zip first'],['年度/交接/压缩说明.txt','CHANNEL-731 zip second'],['年度/流程.md','CHANNEL-731 zip markdown'],['年度/附件.png','fixture-image-original-only']])
    await zipWriter.add(path,new TextReader(content));
  const zipData=await zipWriter.close();
  await page.goto(base+'/admin/resources');
  await page.getByLabel('选择文件',{exact:true}).setInputFiles({name:'多层资料包.zip',mimeType:'application/zip',buffer:Buffer.from(zipData)});
  await page.getByText('找到 4 个文件，可上传 4 个。',{exact:true}).waitFor();
  await page.getByRole('button',{name:'确认文件并进入批量上传',exact:true}).click();
  const zipBatch=page.getByLabel('批量上传',{exact:true});await zipBatch.waitFor();
  await page.getByRole('button',{name:'开始／继续处理',exact:true}).click();
  await page.getByText('已保存并处理 4 / 4 份 · 需要处理 0 份',{exact:true}).waitFor({timeout:30000});
  const zipRows=(await repo.list()).filter(item=>item.archiveOrigin?.archive==='多层资料包.zip');
  assert.equal(zipRows.length,4);assert.equal(new Set(zipRows.map(item=>item.filename)).size,4);
  for(const item of zipRows.filter(item=>!item.filename.endsWith('.png')))assert.equal(item.generation.state,'complete');
  assert(zipRows.some(item=>item.archiveOrigin.path==='年度/交接/压缩说明.txt'));
  await page.screenshot({path:'.qa/screenshots/zip-upload-mobile.png',fullPage:true});
  await page.goto(base+'/library?q='+encodeURIComponent('年度/交接'));
  await page.getByRole('heading',{name:'压缩说明 (2).txt',exact:true}).waitFor();
  await page.reload();await page.getByText('来自 多层资料包.zip：年度/交接/压缩说明.txt',{exact:true}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  // Updating existing metadata sends only refresh requests, never uploads.
  await page.goto(base+'/library?q='+encodeURIComponent('压缩说明'));
  await page.getByRole('checkbox',{name:'选择 压缩说明.txt',exact:true}).check();
  await page.getByRole('checkbox',{name:'选择 压缩说明 (2).txt',exact:true}).check();
  await page.getByRole('button',{name:'更新所选检索信息',exact:true}).click();
  const refreshPanel=page.getByLabel('批量更新检索信息',{exact:true});
  await refreshPanel.getByRole('button',{name:'开始／继续更新',exact:true}).click();
  await refreshPanel.getByText('已完成 2 / 2 份',{exact:true}).waitFor({timeout:30000});
  await refreshPanel.getByRole('button',{name:'关闭',exact:true}).click();
  // Separate upload and summary queues: eight summaries run while the ninth original saves.
  let releaseBatch;batchGate=new Promise(resolve=>{releaseBatch=resolve;});
  await page.goto(base+'/admin/resources');
  await page.getByLabel('选择文件',{exact:true}).setInputFiles(Array.from({length:9},(_,i)=>i+1).map(n=>({name:`批量并行${n}.txt`,mimeType:'text/plain',buffer:Buffer.from(`CHANNEL-731 batch ${n}`)})));
  const batch=page.getByLabel('批量上传',{exact:true});await batch.waitFor();
  await page.getByRole('button',{name:'开始／继续处理',exact:true}).waitFor({state:'visible'});
  await page.getByRole('button',{name:'开始／继续处理',exact:true}).click();
  const pendingBatchRow=batch.locator('.batch-item').filter({hasText:'批量并行9.txt'});
  await pendingBatchRow.getByText('等待整理',{exact:true}).waitFor({timeout:30000});
  assert.equal(batchPeak,8);assert.equal(batchActive,8);
  assert.equal((await repo.list()).filter(item=>item.filename.startsWith('批量并行')).length,9);
  await page.getByRole('button',{name:'暂停后续任务',exact:true}).click();releaseBatch();
  await page.getByRole('button',{name:'开始／继续处理',exact:true}).waitFor();
  await pendingBatchRow.getByText('等待整理',{exact:true}).waitFor();
  await page.screenshot({path:'.qa/screenshots/batch-paused-mobile.png',fullPage:true});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  batchGate=null;await page.getByRole('button',{name:'开始／继续处理',exact:true}).click();
  await pendingBatchRow.getByText('已完成',{exact:true}).waitFor();
  await page.getByText('本轮批量处理结束，请查看每份文件的结果。',{exact:true}).waitFor();
  assert.equal(batchPeak,8);
  // Retry summary only: the original's COS PUT count must not increase.
  generationModelFailure=true;
  await page.goto(base+'/admin/resources');
  await page.getByLabel('选择文件',{exact:true}).setInputFiles([{name:'批量重试.txt',mimeType:'text/plain',buffer:Buffer.from('CHANNEL-731 retry')},{name:'批量附件.zip',mimeType:'application/zip',buffer:Buffer.from('not parsed')}]);
  await page.getByRole('button',{name:'开始／继续处理',exact:true}).click();
  const retryBatch=page.getByLabel('批量上传',{exact:true});
  await retryBatch.getByRole('button',{name:'仅重试摘要',exact:true}).waitFor();
  // Limit response pauses new work; let active uploads finish before retry.
  await page.getByRole('button',{name:'开始／继续处理',exact:true}).waitFor();
  const failedBatchRow=(await repo.list()).find(item=>item.filename==='批量重试.txt');
  const failedOperation=await store.get('operations/'+failedBatchRow.documentVersion);
  const putCount=async()=>(await readFile(path.join(env.CHOIR_COS_FIXTURE,'requests.jsonl'),'utf8')).split('\n').filter(Boolean).map(line=>JSON.parse(line)).filter(item=>item.method==='PUT'&&item.key===failedOperation.storageKey).length;
  assert.equal(await putCount(),1);
  await retryBatch.getByRole('button',{name:'仅重试摘要',exact:true}).click();
  await page.getByRole('button',{name:'开始／继续处理',exact:true}).click();
  await retryBatch.locator('.batch-item').filter({hasText:'批量重试.txt'}).getByText('已完成',{exact:true}).waitFor();
  await page.getByText('本轮批量处理结束，请查看每份文件的结果。',{exact:true}).waitFor();
  const retried=(await repo.list()).find(item=>item.filename==='批量重试.txt');assert.equal(retried.generation.state,'complete');
  assert.equal(await putCount(),1);
  // Independent probe states use a controlled adapter, separate from generation above.
  let probeState = "receiving", probeFailure = false, releaseProbe;
  const probeGate = new Promise(resolve => { releaseProbe = resolve; });
  await context.route(base + "/document-channel?**", async route => {
    const action = new URL(route.request().url()).searchParams.get("action");
    const id = "00000000-0000-4000-8000-000000000001";
    let body;
    if (action === "start") { probeState = "receiving"; body = { id, chunkBytes: 524288, chunks: 1, expiresAt: Date.now() + 300000 }; }
    else if (action === "chunk") body = { id, receivedBytes: 3, totalBytes: 3 };
    else {
      if (action === "finish") {
        probeState = probeFailure ? "failed" : "parsed";
        if (!probeFailure) await probeGate;
      }
      body = { id, state: probeState, receivedBytes: 3, totalBytes: 3,
        ...(probeFailure ? { code: "DOCUMENT_NO_READABLE_TEXT", failedStage: "parsing" } : { sections: 1, tables: 0 }) };
      if (action === "finish" && probeFailure) { await route.fulfill({ status: 503, json: { code: "DOCUMENT_NO_READABLE_TEXT" } }); return; }
    }
    await route.fulfill({ json: body }).catch(() => {}); // Reload may discard the original response.
  });
  await page.goto(base + "/admin/agent-channel");
  await page.getByLabel("选择测试文件", { exact: true }).setInputFiles({ name: "status.txt", mimeType: "text/plain", buffer: Buffer.from("abc") });
  await page.getByRole("button", { name: "开始验证", exact: true }).click();
  const stages = page.getByLabel("验证处理状态", { exact: true });
  await stages.getByText("已提取 1 个片段、0 张表格。", { exact: false }).waitFor();
  assert.match(await stages.innerText(), /摘要与关键词\s+未接入，不执行/);
  assert.match(await page.getByRole("status").innerText(), /约 15 秒/);
  await page.reload(); // Recovery does not depend on the original browser request.
  await stages.getByText("已提取 1 个片段、0 张表格。", { exact: false }).waitFor();
  probeState = "complete"; releaseProbe();
  await page.getByText("接收与解析验证已完成。摘要和关键词未生成。", { exact: true }).waitFor();
  await page.screenshot({ path: ".qa/screenshots/agent-channel-status-mobile.png", fullPage: true });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  probeFailure = true;
  await page.getByLabel("选择测试文件", { exact: true }).setInputFiles({ name: "empty.txt", mimeType: "text/plain", buffer: Buffer.from("   ") });
  await page.getByRole("button", { name: "开始验证", exact: true }).click();
  await page.getByRole("alert").getByText("没有提取到可读文字。", { exact: false }).waitFor();
  assert.match(await stages.innerText(), /文件接收\s+已完成\s+文字提取\s+失败/);
  await page.goto(base + "/library");
  const session = (await context.cookies()).find(c => c.name === "choir-session");
  if (!await page.getByRole("button", { name: "退出登录 ↗" }).isVisible()) await page.getByRole("button", { name: "打开工作区导航" }).click();
  await page.getByRole("button", { name: "退出登录 ↗" }).click(); await page.waitForURL(base + "/login");
  assert.equal((await context.request.get(base + "/api/resources", { headers: { Cookie: `choir-session=${session.value}` } })).status(), 401);
  const token = await identity.login("librarytest", "Test-password-928!"); await identity.revoke("test@example.test");
  assert.equal((await context.request.get(base + "/api/resources", { headers: { Cookie: `choir-session=${token}` } })).status(), 403);
  assert.deepEqual(errors, []);
  console.log("PASS: normal upload (8 MiB) automatically invokes real extraction and the bounded tool loop; version-bound metadata saved, summary editing works in list/detail and survives refresh; score upload skips source delivery and preserves manual-review notice; model failure and wrong-source retry recover, manual keywords survive replacement; download/delete/search/CSRF and probe-state regressions pass. Agent execution uses the real local service with a controlled model; COS and persistence are isolated fixtures, no real cloud writes.");
} catch (error) { console.error(logs.slice(-5000)); throw error; }
finally { await browser?.close(); server.kill("SIGTERM"); server.stdout.destroy(); server.stderr.destroy(); server.unref(); }
