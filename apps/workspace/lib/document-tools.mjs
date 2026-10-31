import { extractDocumentText, assessDocumentSections, DocumentTextError } from "./document-text.mjs";
import { markdownTable, markdownCellText } from "./document-markdown.mjs";

// Half-open ranges; returning only the uncovered intervals makes both tools
// share the same task-local reading policy without suppressing missing rows.
function unreadRanges(start, end, covered = []) {
  const result = []; let cursor = start;
  for (const [a,b] of [...covered].sort((x,y)=>x[0]-y[0])) {
    if (b <= cursor) continue;
    if (a >= end) break;
    if (a > cursor) result.push([cursor,Math.min(a,end)]);
    cursor = Math.max(cursor,b);
    if (cursor >= end) break;
  }
  if (cursor < end) result.push([cursor,end]);
  return result;
}

export const documentToolDefinitions = [
  { type: "function", function: { name: "inspect_document", description: "查看当前文件解析覆盖、异常信号及可读片段目录；不保证语义完整。", parameters: { type: "object", properties: {}, additionalProperties: false } } },
  { type: "function", function: { name: "read_document", description: "读取尚未返回的解析内容；section=all按原文end偏移继续，不用返回text长度推算偏移。已读内容跳过；全文已完整返回的表格无需再read_table确认。表格只能整块读取，过大或已部分按行读取时用read_table补齐。", parameters: { type: "object", properties: { section: { type: "string" }, offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 12000 } }, required: ["section"], additionalProperties: false } } },
  { type: "function", function: { name: "read_table", description: "以Markdown读取未读完整行，每次最多30行，行号从1开始，按nextRow继续。列名为程序编号，原表首行仍是数据行；←/↑简化表示合并延续，↵表示格内换行。context仅为前部行及跨范围来源。复杂层级已简化，勿猜测丢失的对应关系。整表已读则只返回确认。", parameters: { type: "object", properties: { section: { type: "string" }, startRow: { type: "integer", minimum: 1 }, count: { type: "integer", minimum: 1, maximum: 30 } }, required: ["section"], additionalProperties: false } } },
  { type: "function", function: { name: "reparse_document", description: "仅在解析疑似错误时重新提取任务原件。PDF layout为几何阅读顺序；DOCX、DOC、XLSX始终返回Markdown，default和structure同效，不能恢复有意简化的排版关系，不应为此重复解析。不会补写缺失事实。", parameters: { type: "object", properties: { mode: { type: "string", enum: ["default", "layout", "structure"] }, pages: { type: "array", items: { type: "integer", minimum: 1 } } }, required: ["mode"], additionalProperties: false } } },
];

// Task-scoped tools. They cannot fetch COS, access arbitrary files, or call
// external services. dispose() releases both original bytes and parser output.
export function createDocumentTools({ filename, data, maxReparses = 2, parsedDocument = null, copySource = true } = {}) {
  let source = copySource ? Uint8Array.from(data || []) : data, current = parsedDocument, disposed = false, reparses = 0;
  const reads = new Map();
  const repairs = new Set();
  function check() { if (disposed) throw new DocumentTextError("DOCUMENT_TASK_CLOSED"); }
  async function initialize() { check(); if (!current) current = await extractDocumentText({ filename, data: source }); return current; }
  function tableRead(section) {
    return !unreadRanges(0,[...section.text].length,reads.get(section.id)).length ||
      !unreadRanges(1,section.table.rows+1,(reads.get(`${section.id}:rows`)||[]).map(([a,b])=>[a,b+1])).length;
  }
  function sectionDirectory() {
    let position = 0;
    return current.sections.map(s=>{
      const characters = [...s.text].length, start = position; position += characters+2;
      return { id: s.id, page: s.page, kind: s.kind, contentType: s.contentType || current.contentType,
        fullyRead: s.kind === "table" ? tableRead(s) : !unreadRanges(0,characters,reads.get(s.id)).length,
        characters, start, end: start+characters, ...(s.table ? { table: s.table } : {}) };
    });
  }
  function inspect() {
    return { format: current.format, parser: current.parser, mode: current.mode, contentType: current.contentType,
      totalPages: current.totalPages, textBytes: current.textBytes, quality: current.quality,
      sections: sectionDirectory(),
      readRanges: [...reads.entries()].map(([section,ranges]) => ({ section, ranges })), reparses, maxReparses,
      repairAttempts: [...repairs].map(key=>{const [mode,pages]=JSON.parse(key);return {mode,pages};}) };
  }
  return {
    get definitions() {
      if (!current || disposed) return disposed ? [] : documentToolDefinitions;
      // Stop advertising exhausted reading paths on the next model round.
      // execute() still handles stale/parallel requests with a short receipt.
      return documentToolDefinitions.filter(({function: {name}}) => {
        if (name === "read_table") return current.sections.some(s=>s.kind === "table" && !tableRead(s));
        if (name === "read_document") return current.sections.some(s=>s.kind === "table"
          ? !tableRead(s) && !reads.has(`${s.id}:rows`)
          : unreadRanges(0,[...s.text].length,reads.get(s.id)).length > 0);
        if (name === "reparse_document") return reparses < maxReparses;
        return true;
      });
    },
    async initialize() { await initialize(); return inspect(); },
    async execute(name, args = {}) {
      check(); await initialize();
      if (!args || typeof args !== "object" || Array.isArray(args)) throw new DocumentTextError("DOCUMENT_TOOL_INPUT_INVALID");
      if (name === "inspect_document") return inspect();
      if (name === "read_document") {
        const section = args.section === "all" ? { id: "all", text: current.sections.map(s=>s.text).join("\n\n") } : current.sections.find(s => s.id === args.section), offset = args.offset ?? 0, limit = args.limit ?? 4000;
        if (!section || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 12000) throw new DocumentTextError("DOCUMENT_TOOL_INPUT_INVALID");
        const chars = [...section.text];
        if (offset > chars.length) throw new DocumentTextError("DOCUMENT_TOOL_INPUT_INVALID");
        let end = Math.min(chars.length, offset+limit);
        const tables = [];
        if (section.id === "all") {
          let position=0;
          for (const s of current.sections) {
            const length=[...s.text].length;
            if (s.kind === "table") tables.push({ start: position, end: position+length, source: s });
            position += length+2;
          }
        } else if (section.kind === "table") tables.push({ start: 0, end: chars.length, source: section });
        for (const table of tables) {
          if (tableRead(table.source)) continue;
          if (offset > table.start && offset < table.end) throw new DocumentTextError("DOCUMENT_TABLE_USE_READ_TABLE");
          if (offset < table.end && end > table.start && reads.has(`${table.source.id}:rows`)) {
            if (offset >= table.start) throw new DocumentTextError("DOCUMENT_TABLE_USE_READ_TABLE");
            end = table.start;
          }
          if (end > table.start && end < table.end) {
            if (offset === table.start) throw new DocumentTextError("DOCUMENT_TABLE_USE_READ_TABLE");
            end = table.start;
          }
        }
        const pieces = [], skippedSections = [], returnedRanges = [];
        let position = 0;
        for (const s of section.id === "all" ? current.sections : [section]) {
          const length = [...s.text].length, from = Math.max(0,offset-position), to = Math.min(length,end-position);
          if (to > from) {
            const pending = s.kind === "table" && tableRead(s) ? [] : unreadRanges(from,to,reads.get(s.id));
            if (!pending.length) skippedSections.push(s.id);
            for (const [a,b] of pending) {
              pieces.push([...s.text].slice(a,b).join(""));
              returnedRanges.push({section:s.id,offset:a,end:b});
              reads.set(s.id,[...(reads.get(s.id)||[]),[a,b]]);
            }
          }
          position += length+2;
        }
        return { section: section.id, contentType: current.contentType, offset, end, total: chars.length,
          complete: end === chars.length, alreadyRead: pieces.length === 0, skippedSections, returnedRanges, text: pieces.join("\n\n") };
      }
      if (name === "read_table") {
        const section = current.sections.find(s=>s.id === args.section), start = args.startRow ?? 1, count = args.count ?? 10;
        if (section?.kind !== "table" || !Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(count) || count < 1 || count > 30 || start > section.table.rows)
          throw new DocumentTextError("DOCUMENT_TOOL_INPUT_INVALID");
        const documentRange = (({start,end})=>({start,end}))(sectionDirectory().find(s=>s.id===section.id));
        if (tableRead(section)) return { section: section.id, alreadyRead: true, complete: true, nextRow: null, documentRange };
        const covered = (reads.get(`${section.id}:rows`)||[]).map(([a,b])=>[a,b+1]);
        const pending = unreadRanges(start,Math.min(section.table.rows+1,start+count),covered);
        if (!pending.length) return {section:section.id,alreadyRead:true,complete:false,
          nextRow:unreadRanges(1,section.table.rows+1,covered)[0][0],documentRange};
        const [first,until] = pending[0];
        const table = section.tableData;
        // Preserve a merged cell whose origin precedes the requested rows.
        const spanningCells = table.rows.slice(0,first-1).flatMap(r=>r.cells.filter(c=>c.row+c.rowSpan > first));
        const context = first > 1 ? `前部原始行1-${Math.min(3,first-1)}（仅上下文）：\n${markdownTable(table,1,Math.min(3,first-1))}`+
          (spanningCells.length ? `\n跨范围合并来源：${spanningCells.map(c=>`R${c.row}C${c.column}=${markdownCellText(c.text)}`).join("；")}` : "") : "";
        let end = until-1, result;
        do {
          result = { section: section.id, totalRows: table.rows.length, totalColumns: table.columns,
            documentRange, startRow: first, endRow: end,
            nextRow: (unreadRanges(end+1,table.rows.length+1,[...covered,[first,end+1]])[0] ||
              unreadRanges(1,table.rows.length+1,[...covered,[first,end+1]])[0])?.[0] ?? null,
            complete: !unreadRanges(1,table.rows.length+1,[...covered,[first,end+1]]).length,
            contentType:"text/markdown",...(context?{context}:{}),text:markdownTable(table,first,end) };
          if ([...JSON.stringify(result)].length <= 12000) break;
          end--;
        } while (end >= first);
        if (end < first) throw new DocumentTextError("DOCUMENT_TABLE_ROW_TOO_LARGE");
        // Row coverage is separate from text offsets and never implies that the
        // model understood a cell correctly.
        const key = `${section.id}:rows`;
        reads.set(key,[...(reads.get(key)||[]),[first,end]]);
        return result;
      }
      if (name === "reparse_document") {
        if (reparses >= maxReparses) throw new DocumentTextError("DOCUMENT_REPARSE_LIMIT");
        const repairKey=JSON.stringify([args.mode,[...new Set(args.pages || [])].sort((a,b)=>a-b)]);
        if(repairs.has(repairKey))throw new DocumentTextError("DOCUMENT_REPARSE_REDUNDANT");
        repairs.add(repairKey);
        reparses++;
        const parsed = await extractDocumentText({ filename, data: source, mode: args.mode, pages: args.pages });
        // Targeted repair replaces only selected pages; untouched pages remain.
        if (args.pages && current.format === "pdf") {
          const replacements = new Map(parsed.sections.map(s => [s.id,s]));
          const sections = current.sections.map(s => replacements.get(s.id) || s);
          current = { ...parsed, sections, textBytes: new TextEncoder().encode(sections.map(s=>s.text).join("")).byteLength,
            quality: { ...assessDocumentSections(sections, [
              ...current.quality.warnings.filter(w=>!["EMPTY_SECTIONS", "REPLACEMENT_CHARACTERS"].includes(w.code)),
              ...parsed.quality.warnings.filter(w=>!["EMPTY_SECTIONS", "REPLACEMENT_CHARACTERS"].includes(w.code)),
            ]), scope: "targeted-repair" } };
          for (const id of replacements.keys()) reads.delete(id);
        } else { current = parsed; reads.clear(); }
        return inspect();
      }
      throw new DocumentTextError("DOCUMENT_TOOL_UNKNOWN");
    },
    dispose() { source.fill(0); source = null; current = null; reads.clear(); repairs.clear(); disposed = true; },
  };
}
