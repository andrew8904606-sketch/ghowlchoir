import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { extractDocumentText } from "../apps/workspace/lib/document-text.mjs";
import { createDocumentTools } from "../apps/workspace/lib/document-tools.mjs";
import { parseTableRows } from "../apps/workspace/lib/document-structure.mjs";
import { documentMarkdownBlocks } from "../apps/workspace/lib/document-markdown.mjs";
import { markdownRows } from "./helpers/markdown-rows.mjs";
const require = createRequire(import.meta.url);
const JSZip = createRequire(require.resolve("mammoth"))("jszip");

test("repeated repair requests preserve coverage and do not spend another parse", async()=>{
  const tools=createDocumentTools({filename:"test.pdf",data:pdfFixture(["FIRST","SECOND"])});
  try {
    await tools.initialize();
    await tools.execute("reparse_document",{mode:"layout",pages:[2]});
    await tools.execute("read_document",{section:"all",limit:12000});
    await assert.rejects(tools.execute("reparse_document",{mode:"layout",pages:[2,2]}),{code:"DOCUMENT_REPARSE_REDUNDANT"});
    const inspection=await tools.execute("inspect_document");
    assert.equal(inspection.reparses,1);
    assert(inspection.sections.every(s=>s.fullyRead));
  } finally {tools.dispose();}
});

function pdfFixture(pages) {
  const objects = ["", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"], kids = [];
  for (const text of pages) {
    const content = text ? `BT /F1 12 Tf 50 740 Td (${text}) Tj ET` : "";
    const page = objects.length+1, stream = page+1; kids.push(`${page} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${stream} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  }
  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(" ")}] >>`;
  let result = "%PDF-1.4\n", offsets = [0];
  objects.forEach((value,i) => { offsets.push(Buffer.byteLength(result)); result += `${i+1} 0 obj\n${value}\nendobj\n`; });
  const start = Buffer.byteLength(result);
  result += `xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  result += offsets.slice(1).map(n=>`${String(n).padStart(10,"0")} 00000 n \n`).join("");
  result += `trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(result));
}
async function docxFixture(customBody) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>合唱团音乐会</w:t></w:r></w:p><w:p><w:r><w:t>预算与人员安排</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>预算</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2460元</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>归档结束标记</w:t></w:r></w:p></w:body></w:document>');
  if (customBody !== undefined) zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${customBody}</w:body></w:document>`);
  return zip.generateAsync({ type: "uint8array" });
}
test("real PDF parser covers every page and marks blank pages without inventing text", async () => {
  const parsed = await extractDocumentText({ filename: "test.pdf", data: pdfFixture(["START-731", "", "END-956"]) });
  assert.equal(parsed.totalPages, 3);
  assert.equal(parsed.sections.length, 3);
  assert(parsed.sections[0].text.includes("START-731"));
  assert(parsed.sections[2].text.includes("END-956"));
  assert.deepEqual(parsed.quality.emptySections, ["page-2"]);
  assert.equal(parsed.quality.completeness, "unchecked");
});
test("real DOCX parser retains Chinese beginning, table text and ending", async () => {
  const parsed = await extractDocumentText({ filename: "test.docx", data: await docxFixture() });
  const text = parsed.sections.map(s=>s.text).join("\n");
  for (const marker of ["合唱团音乐会", "2460元", "归档结束标记"]) assert(text.includes(marker));
});
test("DOCX repair uses preserved table structure rather than model transcription", async () => {
  const tools = createDocumentTools({ filename: "test.docx", data: await docxFixture() });
  await tools.initialize();
  const repaired = await tools.execute("reparse_document", { mode: "structure" });
  assert.equal(repaired.contentType, "text/markdown");
  const result = await tools.execute("read_document", { section: repaired.sections.find(s=>s.kind === "table").id });
  assert(!result.text.includes("<table>")); assert(result.text.includes("2460元"));
  tools.dispose();
});
test("default DOCX parsing preserves empty cell positions, spanning headers and distinct source tables", async () => {
  const cell = (text, props="")=>`<w:tc><w:tcPr>${props}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const body = values=>`<w:tbl><w:tr>${cell("项目",'<w:vMerge w:val="restart"/>')}${cell("春季",'<w:gridSpan w:val="2"/>')}${cell("秋季",'<w:gridSpan w:val="2"/>')}</w:tr><w:tr>${cell("",'<w:vMerge/>')}${["预算","实际","预算","实际"].map(x=>cell(x)).join("")}</w:tr><w:tr>${cell("场租")}${values.map(x=>cell(x)).join("")}</w:tr></w:tbl>`;
  const a = createDocumentTools({filename:"a.docx",data:await docxFixture(body(["1200","","900","950"]))});
  const b = createDocumentTools({filename:"b.docx",data:await docxFixture(body(["","1200","900","950"]))});
  const info = await a.initialize();
  assert.equal(info.contentType,"text/markdown"); assert.equal(info.sections[0].table.hasSpans,true);
  assert(info.quality.warnings.some(w=>w.code === "TABLE_MERGES_SIMPLIFIED"));
  const rowsA = await a.execute("read_table",{section:"table-1"});
  const rowsB = await b.execute("read_table",{section:"table-1"});
  assert.deepEqual(markdownRows(rowsA.text)[2],["场租","1200","","900","950"]);
  assert.deepEqual(markdownRows(rowsB.text)[2],["场租","","1200","900","950"]);
  assert.deepEqual(markdownRows(rowsA.text)[1],["↑","预算","实际","预算","实际"]);
  assert.deepEqual(markdownRows(rowsA.text)[0],["项目","春季","←","秋季","←"]);
  assert.equal((await a.execute("read_document",{section:"all"})).alreadyRead,true);
  assert.equal((await b.execute("read_document",{section:"all"})).alreadyRead,true);
  a.dispose(); b.dispose();
});
test("long tables paginate by intact rows and retain spanning origins and leading context", async () => {
  const tc=(v,props="")=>`<w:tc><w:tcPr>${props}</w:tcPr><w:p><w:r><w:t>${v}</w:t></w:r></w:p></w:tc>`;
  const data=await docxFixture(`<w:tbl>${Array.from({length:20},(_,i)=>`<w:tr>${tc(i===0?"共用项目":"",i===0?'<w:vMerge w:val="restart"/>':'<w:vMerge/>')}${tc(`row-${i+1}`)}</w:tr>`).join("")}</w:tbl>`);
  const tools=createDocumentTools({filename:"long.docx",data});
  const result=await tools.execute("read_table",{section:"table-1",startRow:8,count:3});
  assert.deepEqual(markdownRows(result.text).map(r=>r[1]),["row-8","row-9","row-10"]); assert.equal(result.nextRow,11);
  assert.equal(result.startRow,8);assert.equal(result.endRow,10);
  assert(result.context.includes("共用项目"));assert(result.context.includes("R1C1="));
  assert.equal(markdownRows(result.text)[0][0],"↑");
  await assert.rejects(tools.execute("read_document",{section:"table-1",limit:15}),{code:"DOCUMENT_TABLE_USE_READ_TABLE"});
  await assert.rejects(tools.execute("read_document",{section:"all",offset:5}),{code:"DOCUMENT_TABLE_USE_READ_TABLE"});
  tools.dispose();
});
test("whole-document chunks stop before a table rather than returning partial table markup", async()=>{
  const tools=createDocumentTools({filename:"test.docx",data:await docxFixture()});
  const info=await tools.initialize(), table=info.sections.find(s=>s.kind==="table");
  const first=await tools.execute("read_document",{section:"all",limit:table.start+5});
  assert.equal(first.end,table.start);assert(!first.text.includes("2460元"));
  const fullTable=await tools.execute("read_document",{section:table.id,limit:12000});
  assert.deepEqual(markdownRows(fullTable.text),[["预算","2460元"]]);
  assert.equal(fullTable.complete,true);tools.dispose();
});
test("formatting-only DOCX does not count HTML tags as readable document content",async()=>{
  await assert.rejects(extractDocumentText({filename:"blank.docx",data:await docxFixture('<w:p/>')}),{code:"DOCUMENT_NO_READABLE_TEXT"});
});
test("nested tables keep their markup without being mistaken for outer rows or columns",()=>{
  const parsed=parseTableRows('<table><tr><td>说明<table><tr><td>内列一</td><td>内列二</td></tr></table></td><td>外列二</td></tr></table>');
  assert.equal(parsed.rows.length,1);assert.equal(parsed.columns,2);
  assert(parsed.rows[0].cells[0].nestedContentHtml.includes('<table>'));
  assert.equal(parsed.rows[0].cells[1].text,'外列二');
});
test("a row exceeding the tool response limit fails explicitly instead of truncating cells",async()=>{
  const tools=createDocumentTools({filename:'long.docx',data:await docxFixture(`<w:tbl><w:tr><w:tc><w:p><w:r><w:t>${'长'.repeat(13000)}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`)});
  await assert.rejects(tools.execute('read_table',{section:'table-1'}),{code:'DOCUMENT_TABLE_ROW_TOO_LARGE'});
  tools.dispose();
});
test("targeted PDF reread keeps other pages and clears only repaired-page read coverage", async () => {
  const tools = createDocumentTools({ filename: "test.pdf", data: pdfFixture(["FIRST", "SECOND", "THIRD"]) });
  await tools.execute("read_document", { section: "page-1" });
  await tools.execute("read_document", { section: "page-2" });
  const info = await tools.execute("reparse_document", { mode: "layout", pages: [2] });
  assert.equal(info.sections.length, 3);
  assert(info.readRanges.some(r=>r.section === "page-1"));
  assert(!info.readRanges.some(r=>r.section === "page-2"));
  assert.equal((await tools.execute("read_document", { section: "page-3" })).text, "THIRD");
  tools.dispose();
});
test("Unicode read boundaries, repair budgets and task cleanup are enforced", async () => {
  const tools = createDocumentTools({ filename: "text.txt", data: new TextEncoder().encode("甲😀乙"), maxReparses: 0 });
  const result = await tools.execute("read_document", { section: "text", offset: 1, limit: 1 });
  assert.equal(result.text, "😀"); assert.equal(result.complete, false);
  await assert.rejects(tools.execute("read_document", { section: "text", offset: -1 }), { code: "DOCUMENT_TOOL_INPUT_INVALID" });
  await assert.rejects(tools.execute("reparse_document", { mode: "default" }), { code: "DOCUMENT_REPARSE_LIMIT" });
  tools.dispose();
  await assert.rejects(tools.execute("inspect_document"), { code: "DOCUMENT_TASK_CLOSED" });
});
test("whole-document reading reports all section coverage and targeted repair retains blank-page warnings", async () => {
  const tools = createDocumentTools({ filename: "test.pdf", data: pdfFixture(["FIRST", "", "THIRD"]) });
  await tools.execute("read_document", { section: "all", limit: 12000 });
  const result = await tools.execute("reparse_document", { mode: "layout", pages: [1] });
  assert.deepEqual(result.quality.emptySections, ["page-2"]);
  assert(result.quality.warnings.some(w=>w.code === "EMPTY_SECTIONS"));
  assert(result.readRanges.some(r=>r.section === "page-3"));
  tools.dispose();
});
test("unsupported, corrupt, blank-only and undecodable inputs fail explicitly", async () => {
  await assert.rejects(extractDocumentText({ filename: "audio.mp3", data: new Uint8Array([1]) }), { code: "DOCUMENT_FORMAT_UNSUPPORTED" });
  await assert.rejects(extractDocumentText({ filename: "bad.docx", data: new Uint8Array([1,2,3]) }), { code: "DOCUMENT_PARSE_FAILED" });
  await assert.rejects(extractDocumentText({ filename: "scan.pdf", data: pdfFixture([""]) }), { code: "DOCUMENT_NO_READABLE_TEXT" });
  await assert.rejects(extractDocumentText({ filename: "bad.txt", data: new Uint8Array([255]) }), { code: "DOCUMENT_ENCODING_UNSUPPORTED" });
});

test("whole-document and table tools share completion so neither path repeats a complete table",async()=>{
  const tools=createDocumentTools({filename:"test.docx",data:await docxFixture()});
  const first=await tools.execute("read_document",{section:"all",limit:12000});
  assert(first.text.includes("2460元"));
  const second=await tools.execute("read_table",{section:"table-1"});
  assert.equal(second.alreadyRead,true);assert.equal(second.complete,true);assert(!second.rows);
  assert.equal((await tools.execute("read_document",{section:"all",limit:12000})).text,"");
  const info=await tools.execute("inspect_document");assert(info.sections.every(s=>s.fullyRead));
  assert(!tools.definitions.some(t=>["read_document","read_table"].includes(t.function.name)));
  tools.dispose();

  const reverse=createDocumentTools({filename:"test.docx",data:await docxFixture()});
  await reverse.execute("read_table",{section:"table-1"});
  const rest=await reverse.execute("read_document",{section:"all",limit:12000});
  assert(rest.text.includes("归档结束标记"));assert(!rest.text.includes("2460元"));
  assert(rest.skippedSections.includes("table-1"));
  assert.equal(rest.end,rest.total);reverse.dispose();
});

test("overlapping table pages return only unread rows and completion requires filling all gaps",async()=>{
  const tc=v=>`<w:tc><w:p><w:r><w:t>${v}</w:t></w:r></w:p></w:tc>`;
  const tools=createDocumentTools({filename:"test.docx",data:await docxFixture(`<w:tbl>${Array.from({length:5},(_,i)=>`<w:tr>${tc(`row-${i+1}`)}</w:tr>`).join("")}</w:tbl>`)});
  await tools.execute("read_table",{section:"table-1",startRow:1,count:2});
  const overlap=await tools.execute("read_table",{section:"table-1",startRow:2,count:2});
  assert.deepEqual(markdownRows(overlap.text),[["row-3"]]);assert.equal(overlap.complete,false);
  await assert.rejects(tools.execute("read_document",{section:"table-1",limit:12000}),{code:"DOCUMENT_TABLE_USE_READ_TABLE"});
  const tail=await tools.execute("read_table",{section:"table-1",startRow:5,count:1});
  assert.equal(tail.complete,false);assert.equal(tail.nextRow,4);
  const last=await tools.execute("read_table",{section:"table-1",startRow:4,count:1});
  assert.equal(last.complete,true);assert.equal(last.nextRow,null);
  assert.equal((await tools.execute("read_table",{section:"table-1"})).alreadyRead,true);
  await tools.execute("reparse_document",{mode:"structure"});
  assert(tools.definitions.some(t=>t.function.name==="read_table"));
  assert.equal((await tools.execute("read_table",{section:"table-1",count:1})).startRow,1);
  tools.dispose();
});

test("Markdown escapes literal markup and pipes and flattens nested table content without HTML fallback",()=>{
  const blocks=documentMarkdownBlocks('<h2>标题</h2><table><tr><td>A|B &lt;script&gt; `x` \\tail<br>下一行</td><td>说明<table><tr><td>内列一</td><td>内列二</td></tr></table></td></tr></table>');
  const table=blocks[1];
  assert.equal(blocks[0].text,"## 标题");
  assert.equal(table.contentType,"text/markdown");assert(!table.text.includes('<table>'));
  assert.equal(markdownRows(table.text)[0][0],"A|B <script> `x` \\tail ↵ 下一行");
  assert(markdownRows(table.text)[0][1].includes("内列一 / 内列二"));
  assert.equal(table.table.nestedFlattened,true);
  assert(!JSON.stringify(table.tableData).includes("nestedContentHtml"));
});

test("model observations expose Markdown without internal grids or per-cell JSON",async()=>{
  const tools=createDocumentTools({filename:"test.docx",data:await docxFixture()});
  const info=await tools.initialize();
  const row=await tools.execute("read_table",{section:"table-1"});
  assert.equal(row.contentType,"text/markdown");
  assert(!Object.hasOwn(row,"rows"));assert(!Object.hasOwn(row,"spanningCells"));
  for(const observation of [info,row]) {
    const json=JSON.stringify(observation);
    assert(!json.includes('"tableData"'));assert(!json.includes('"grid"'));
    assert(!json.includes('<table>'));assert(!json.includes('nestedContentHtml'));
  }
  assert.deepEqual(markdownRows(row.text),[["预算","2460元"]]);
  tools.dispose();
});
