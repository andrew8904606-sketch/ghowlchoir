import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { DocumentTextError } from "./document-text.mjs";

const require = createRequire(import.meta.url);
const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const MAX_GRID_CELLS = 100000;
let docRuntime;

// Only the parser runtime is shared. Original bytes and ASTs stay task-local.
async function legacyRuntime() {
  if (!docRuntime) docRuntime = (async () => {
    const api = await import("@firecrawl/anydoc-wasm");
    api.initSync({ module: await readFile(require.resolve("@firecrawl/anydoc-wasm/anydoc_wasm_bg.wasm")) });
    return api;
  })().catch(error => { docRuntime = undefined; throw error; });
  return docRuntime;
}

function inlines(items = []) {
  return items.map(item => {
    if (item.kind === "text" || item.kind === "math") return escape(item.text || "");
    if (item.kind === "link") return inlines(item.content);
    if (item.kind === "lineBreak") return "<br>";
    if (item.kind === "checkbox") return item.checked ? "☑" : "☐";
    if (item.kind === "noteRef") return escape(`[注:${item.noteId}]`);
    if (item.kind === "image") return escape(item.alt || "");
    return "";
  }).join("");
}
function blocks(items, budget) {
  return items.map(block => {
    if (block.kind === "table") {
      const table = block.table;
      budget.cells += table.grid.reduce((n, row) => n + row.length, 0);
      if (budget.cells > MAX_GRID_CELLS) throw new DocumentTextError("DOCUMENT_TABLE_TOO_LARGE");
      return `<table>${table.grid.map((row, r) => `<tr>${row.map(slot => {
        if (slot.kind === "covered") return "";
        const cell = slot.cell, tag = r < table.headerRows ? "th" : "td";
        return `<${tag} rowspan="${cell.rowSpan}" colspan="${cell.colSpan}">${blocks(cell.blocks, budget)}</${tag}>`;
      }).join("")}</tr>`).join("")}</table>`;
    }
    if (block.kind === "list") {
      const list = block.list, tag = list.marker === "bullet" ? "ul" : "ol";
      return `<${tag}${tag === "ol" ? ` start="${list.start || 1}"` : ""}>${list.items.map(item => `<li>${escape(item.markerLabel || "")}${blocks(item.blocks, budget)}</li>`).join("")}</${tag}>`;
    }
    if (block.kind === "blockQuote") return `<blockquote>${blocks(block.blocks, budget)}</blockquote>`;
    if (block.kind === "rule") return "<hr>";
    const tag = block.kind === "heading" ? `h${Math.min(6, Math.max(1, block.level || 1))}` : "p";
    return `<${tag}>${block.content ? inlines(block.content) : escape(block.text || "")}</${tag}>`;
  }).join("");
}

export async function extractLegacyDoc(data) {
  const api = await legacyRuntime();
  if (api.formatFromBytes(data) !== "doc") throw new DocumentTextError("DOCUMENT_FORMAT_MISMATCH");
  let document;
  try { document = api.toDocument(data, "doc"); }
  catch (error) {
    if (error.code === "encrypted") throw new DocumentTextError("DOCUMENT_PASSWORD_REQUIRED");
    if (error.code === "resourceLimit") throw new DocumentTextError("DOCUMENT_TOO_LARGE");
    throw error;
  }
  const budget = { cells: 0 }, warnings = [];
  const html = blocks(document.blocks, budget) + document.notes.map(note =>
    `<p>${escape(`[${note.id}]`)}</p>${blocks(note.blocks, budget)}`).join("");
  if (document.assets.length) warnings.push({ code: "NON_TEXT_ASSETS_NOT_READ", count: document.assets.length });
  return { html, warnings };
}

function scalar(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "object") return String(value);
  if (value.richText) return value.richText.map(part => part.text).join("");
  if (value.text !== undefined) return String(value.text);
  if (value.error) return String(value.error);
  throw new DocumentTextError("DOCUMENT_CELL_TYPE_UNSUPPORTED");
}

export async function extractXlsx(data) {
  // The in-memory build avoids pulling unzipper's optional S3 client into the Agent bundle.
  const { default: ExcelJS } = await import("exceljs/dist/exceljs.min.js");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(data), { ignoreNodes: ["drawing", "picture", "extLst"] });
  const warnings = [], parts = [];
  let totalCells = 0, formulaCount = 0, missingResults = 0, hasContent = false;
  for (const sheet of workbook.worksheets) {
    let maxRow = 0, maxColumn = 0;
    // Ignore style-only trailing rows, but never collapse gaps between values.
    sheet.eachRow(row => row.eachCell(cell => {
      if (cell.value !== null && cell.value !== undefined) {
        maxRow = Math.max(maxRow, cell.row); maxColumn = Math.max(maxColumn, cell.col);
      }
    }));
    const merges = (sheet.model.merges || []).map(range => {
      const [first, last = first] = range.split(":");
      const start = sheet.getCell(first), end = sheet.getCell(last);
      maxRow = Math.max(maxRow, end.row); maxColumn = Math.max(maxColumn, end.col);
      return { row: start.row, column: start.col, rowSpan: end.row-start.row+1, columnSpan: end.col-start.col+1 };
    });
    totalCells += maxRow * maxColumn;
    if (totalCells > MAX_GRID_CELLS) throw new DocumentTextError("DOCUMENT_TABLE_TOO_LARGE");
    if (sheet.state !== "visible") warnings.push({ code: "HIDDEN_SHEET_INCLUDED", sheet: sheet.name });
    parts.push(`<h2>${escape(sheet.name)}</h2>`);
    if (!maxRow || !maxColumn) { warnings.push({ code: "EMPTY_SHEET", sheet: sheet.name }); continue; }
    const origins = new Map(merges.map(m => [`${m.row}:${m.column}`, m]));
    const rows = [];
    for (let row = 1; row <= maxRow; row++) {
      const cells = [];
      for (let column = 1; column <= maxColumn; column++) {
        const cell = sheet.getCell(row, column), merge = origins.get(`${row}:${column}`);
        if (cell.isMerged && cell.master.address !== cell.address) continue;
        let text;
        if (cell.type === ExcelJS.ValueType.Formula) {
          formulaCount++;
          if (cell.result === undefined || cell.result === null) missingResults++;
          text = `公式=${cell.formula}；缓存结果=${cell.result === undefined || cell.result === null ? "缺失" : scalar(cell.result)}（未重新计算）`;
        } else text = scalar(cell.value);
        if (text.trim()) hasContent = true;
        if (text && cell.numFmt && !["General", "@"].includes(cell.numFmt)) text += ` [数字格式:${cell.numFmt}]`;
        cells.push(`<td${merge ? ` rowspan="${merge.rowSpan}" colspan="${merge.columnSpan}"` : ""}>${escape(text)}</td>`);
      }
      rows.push(`<tr>${cells.join("")}</tr>`);
    }
    parts.push(`<table>${rows.join("")}</table>`);
  }
  if (!hasContent) throw new DocumentTextError("DOCUMENT_NO_READABLE_TEXT");
  if (formulaCount) warnings.push({ code: "FORMULA_CACHED_NOT_RECALCULATED", count: formulaCount });
  if (missingResults) warnings.push({ code: "FORMULA_RESULT_MISSING", count: missingResults });
  return { html: parts.join(""), warnings, sheets: workbook.worksheets.length };
}
