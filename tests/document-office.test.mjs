import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { readFile } from "node:fs/promises";
import { extractDocumentText } from "../apps/workspace/lib/document-text.mjs";
import { createDocumentTools } from "../apps/workspace/lib/document-tools.mjs";
import { markdownRows } from "./helpers/markdown-rows.mjs";

async function fixture(build) {
  const workbook = new ExcelJS.Workbook();
  build(workbook);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

test("legacy DOC uses the binary parser and preserves first, middle and final body blocks", async () => {
  const data = new Uint8Array(await readFile(new URL("./fixtures/document-office/handmade-blockstyle.doc", import.meta.url)));
  const tools = createDocumentTools({ filename: "test.doc", data });
  const info = await tools.initialize();
  assert.equal(info.parser, "anydoc-wasm");
  const result = await tools.execute("read_document", { section: "all", limit: 12000 });
  assert(result.text.includes("Body before."));
  assert(result.text.includes("A quotation."));
  assert(result.text.includes("Body after."));
  assert.equal(result.complete, true);
  tools.dispose();
});

test("XLSX keeps separate sheets, leading gaps, empty cells and merged header coordinates", async () => {
  const data = await fixture(w => {
    const s = w.addWorksheet("预算 <2026>");
    s.getCell("B2").value = "春季"; s.mergeCells("B2:C2");
    s.getCell("B3").value = "预算"; s.getCell("C3").value = "实际";
    s.getCell("A4").value = "场租"; s.getCell("B4").value = 1200;
    s.getCell("C5").value = 0;
    w.addWorksheet("隐藏说明", { state: "hidden" }).getCell("A1").value = "归档结束";
  });
  const tools = createDocumentTools({ filename: "test.xlsx", data });
  const info = await tools.initialize();
  assert.equal(info.parser, "exceljs");
  assert.equal(info.sections.filter(s => s.kind === "table").length, 2);
  assert(info.quality.warnings.some(w => w.code === "HIDDEN_SHEET_INCLUDED"));
  const t = await tools.execute("read_table", { section: "table-1" });
  assert.equal(t.totalRows, 5); assert.equal(t.totalColumns, 3);
  assert.deepEqual(markdownRows(t.text)[0], ["", "", ""]);
  assert.deepEqual(markdownRows(t.text)[1], ["", "春季", "←"]);
  assert.deepEqual(markdownRows(t.text)[3], ["场租", "1200", ""]);
  assert.equal(markdownRows(t.text)[4][2], "0");
  assert.equal(markdownRows((await tools.execute("read_table", { section: "table-2" })).text)[0][0], "归档结束");
  tools.dispose();
});

test("XLSX retains formula, zero cache, missing cache, rich text and number format without evaluating", async () => {
  const data = await fixture(w => {
    const s = w.addWorksheet("公式");
    s.getCell("A1").value = { formula: "1-1", result: 0 };
    s.getCell("B1").value = { formula: "SUM(A1:A2)" };
    s.getCell("C1").value = 0.25; s.getCell("C1").numFmt = "0%";
    s.getCell("D1").value = { richText: [{ text: "合唱" }, { text: "团" }] };
    s.getCell("E1").value = "<script>data</script>";
  });
  const tools = createDocumentTools({ filename: "test.xlsx", data });
  const info = await tools.initialize();
  assert.equal(info.quality.warnings.find(w => w.code === "FORMULA_RESULT_MISSING").count, 1);
  const row = markdownRows((await tools.execute("read_table", { section: "table-1" })).text)[0];
  assert.match(row[0], /缓存结果=0/);
  assert.match(row[1], /缓存结果=缺失/);
  assert.match(row[2], /0.25.*0%/);
  assert.equal(row[3], "合唱团");
  assert.equal(row[4], "<script>data</script>");
  tools.dispose();
});

test("XLSX sparse oversized grids and corrupt office inputs fail without silent truncation", async () => {
  const huge = await fixture(w => { w.addWorksheet("稀疏").getCell("Z10000").value = "远端数据"; });
  await assert.rejects(extractDocumentText({ filename: "test.xlsx", data: huge }), { code: "DOCUMENT_TABLE_TOO_LARGE" });
  await assert.rejects(extractDocumentText({ filename: "test.xlsx", data: new Uint8Array([1, 2]) }), { code: "DOCUMENT_PARSE_FAILED" });
  await assert.rejects(extractDocumentText({ filename: "test.doc", data: new Uint8Array([1, 2]) }), { code: "DOCUMENT_FORMAT_MISMATCH" });
});

test("empty XLSX sheet names and formatting alone do not count as document text", async () => {
  const data = await fixture(w => { const s = w.addWorksheet("空白表"); s.getCell("C5").numFmt = "0%"; });
  await assert.rejects(extractDocumentText({ filename: "empty.xlsx", data }), { code: "DOCUMENT_NO_READABLE_TEXT" });
});
