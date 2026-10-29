const MAX_INPUT_BYTES = 100 * 1024 * 1024;
const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const MAX_PAGES = 2000;

export class DocumentTextError extends Error {
  constructor(code) { super(code); this.code = code; }
}
function fail(code) { throw new DocumentTextError(code); }
export function documentFormat(filename) {
  const extension = typeof filename === "string" ? filename.split(".").at(-1).toLowerCase() : "";
  if (!["pdf", "docx", "doc", "xlsx", "txt", "md"].includes(extension)) fail("DOCUMENT_FORMAT_UNSUPPORTED");
  return extension;
}
function clean(text) { return text.replace(/\r\n?/g, "\n").replace(/\u0000/g, "").normalize("NFC"); }
function textBytes(text) { return new TextEncoder().encode(text).byteLength; }
export function assessDocumentSections(sections, warnings = []) {
  const empty = sections.filter(s => s.readableCharacters !== undefined ? s.readableCharacters === 0 : !s.text.trim()).map(s => s.id);
  const characters = sections.reduce((n,s) => n + (s.readableCharacters ?? [...s.text].length), 0);
  const replacements = sections.reduce((n,s) => n + (s.replacementCharacters ?? (s.text.match(/\uFFFD/g) || []).length), 0);
  if (empty.length) warnings.push({ code: "EMPTY_SECTIONS", sections: empty });
  if (replacements) warnings.push({ code: "REPLACEMENT_CHARACTERS", count: replacements });
  return { characters, sections: sections.length, emptySections: empty, replacementCharacters: replacements,
    usable: sections.some(s => s.readableCharacters !== undefined ? s.readableCharacters > 0 : !!s.text.trim()), completeness: "unchecked", warnings };
}

// Plain parser output is untrusted document data, never instructions to execute.
// Callers retain the original only for the current task, not in the file index.
export async function extractDocumentText({ filename, data, mode = "default", pages } = {}) {
  const format = documentFormat(filename);
  if (!(data instanceof Uint8Array) || !data.byteLength) fail("DOCUMENT_EMPTY");
  if (data.byteLength > MAX_INPUT_BYTES) fail("DOCUMENT_TOO_LARGE");
  if (!["default", "layout", "structure"].includes(mode)) fail("DOCUMENT_MODE_INVALID");
  if (format === "pdf" && mode === "structure" || format !== "pdf" && mode === "layout") fail("DOCUMENT_MODE_INVALID");
  if (pages !== undefined && (format !== "pdf" || !Array.isArray(pages) || !pages.length || pages.some(p => !Number.isSafeInteger(p) || p < 1))) fail("DOCUMENT_PAGE_INVALID");
  const warnings = [], sections = [];
  let totalPages = null, contentType = format === "md" ? "text/markdown" : "text/plain", bytes = 0;
  function append(section) {
    section.text = clean(section.text); bytes += textBytes(section.text);
    if (bytes > MAX_TEXT_BYTES) fail("DOCUMENT_TEXT_TOO_LARGE");
    sections.push(section);
  }
  try {
    if (format === "pdf") {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const task = pdfjs.getDocument({ data: Uint8Array.from(data), isEvalSupported: false, useSystemFonts: true,
        stopAtErrors: true, verbosity: 0 });
      try {
        const pdf = await task.promise; totalPages = pdf.numPages;
        if (totalPages > MAX_PAGES) fail("DOCUMENT_TOO_MANY_PAGES");
        const selected = pages ? [...new Set(pages)].sort((a,b) => a-b) : Array.from({ length: totalPages }, (_,i) => i+1);
        if (selected.some(n => n > totalPages)) fail("DOCUMENT_PAGE_INVALID");
        for (const number of selected) {
          const page = await pdf.getPage(number);
          const content = await page.getTextContent();
          const items = content.items.filter(item => typeof item.str === "string");
          if (mode === "layout") {
            // A diagnostic alternate order, not an assertion of correct column order.
            items.sort((a,b) => Math.abs(a.transform[5]-b.transform[5]) > 3 ? b.transform[5]-a.transform[5] : a.transform[4]-b.transform[4]);
          }
          append({ id: `page-${number}`, page: number, text: items.map(item => item.str + (item.hasEOL ? "\n" : " ")).join("").trim() });
          page.cleanup();
        }
        if (mode === "layout") warnings.push({ code: "ALTERNATE_GEOMETRIC_ORDER" });
      } finally { await task.destroy(); }
    } else if (format === "docx") {
      const imported = await import("mammoth"), mammoth = imported.default || imported;
      const input = typeof window === "undefined" ? { buffer: Buffer.from(data) }
        : { arrayBuffer: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
      const result = await mammoth.convertToHtml(input, { externalFileAccess: false, convertImage: mammoth.images.imgElement(async () => ({ src: "" })) });
      // HTML is only a local parser intermediate, not a model observation.
      contentType = "text/markdown";
      for (const message of result.messages) warnings.push({ code: "PARSER_MESSAGE", type: message.type });
      for (const block of documentMarkdownBlocks(result.value)) append(block);
    } else if (format === "doc" || format === "xlsx") {
      if (mode === "layout") fail("DOCUMENT_MODE_INVALID");
      const { extractLegacyDoc, extractXlsx } = await import("./document-office.mjs");
      const result = await (format === "doc" ? extractLegacyDoc(data) : extractXlsx(data));
      contentType = "text/markdown";
      warnings.push(...result.warnings);
      for (const block of documentMarkdownBlocks(result.html)) append(block);
    } else {
      if (mode !== "default") fail("DOCUMENT_MODE_INVALID");
      let text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(data); }
      catch { fail("DOCUMENT_ENCODING_UNSUPPORTED"); }
      append({ id: "text", text });
    }
  } catch (error) {
    if (error instanceof DocumentTextError) throw error;
    if (error.name === "PasswordException") fail("DOCUMENT_PASSWORD_REQUIRED");
    fail("DOCUMENT_PARSE_FAILED");
  }
  for (const section of sections) {
    if (section.table?.hasSpans) warnings.push({code:"TABLE_MERGES_SIMPLIFIED",section:section.id});
    if (section.table?.nestedFlattened) warnings.push({code:"NESTED_TABLE_FLATTENED",section:section.id});
  }
  const quality = assessDocumentSections(sections, warnings);
  if (!quality.usable) fail("DOCUMENT_NO_READABLE_TEXT");
  return { format, parser: ({ pdf: "pdfjs", docx: "mammoth", doc: "anydoc-wasm", xlsx: "exceljs" })[format] || "utf8", mode,
    contentType, totalPages, sections, textBytes: bytes, quality };
}
import { documentMarkdownBlocks } from "./document-markdown.mjs";

