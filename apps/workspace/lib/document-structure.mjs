import { parseFragment, serializeOuter } from "parse5";

function nodeText(node) {
  if (node.nodeName === "#text") return node.value;
  if (node.tagName === "br") return "\n";
  return (node.childNodes || []).map(nodeText).join("") + (["p", "li"].includes(node.tagName) ? "\n" : "");
}
function tableRows(node) {
  return (node.childNodes || []).flatMap(child => child.tagName === "tr" ? [child]
    : ["thead", "tbody", "tfoot"].includes(child.tagName) ? child.childNodes.filter(n => n.tagName === "tr") : []);
}
function attribute(node, name) { return node.attrs?.find(a=>a.name === name)?.value; }
function containsTable(node) { return (node.childNodes || []).some(child=>child.tagName === "table" || containsTable(child)); }

// Coordinates are source positions, not inferred business meanings. Empty cells
// remain actual cells; merged cells retain their original spans.
export function parseTableRows(html) {
  const table = parseFragment(html).childNodes.find(n=>n.tagName === "table");
  if (!table) throw new Error("DOCUMENT_TABLE_INVALID");
  const nodes = tableRows(table), occupiedUntil = [], rows = [];
  let columns = 0;
  for (let index=0;index<nodes.length;index++) {
    const cells = []; let column = 0;
    for (const node of nodes[index].childNodes.filter(n=>["td", "th"].includes(n.tagName))) {
      const span = (name) => {
        const raw = attribute(node,name);
        if (name === "rowspan" && raw === "0") return nodes.length-index;
        const value = Number(raw ?? 1);
        if (!Number.isSafeInteger(value) || value < 1 || value > 10000) throw new Error("DOCUMENT_TABLE_SPAN_INVALID");
        return value;
      };
      const rowSpan = span("rowspan"), columnSpan = span("colspan");
      while (Array.from({length:columnSpan},(_,i)=>occupiedUntil[column+i] > index).some(Boolean)) column++;
      for (let j=0;j<columnSpan;j++) occupiedUntil[column+j] = index+rowSpan;
      cells.push({ row: index+1, column: column+1, rowSpan, columnSpan, header: node.tagName === "th", text: nodeText(node).trim(),
        ...(containsTable(node) ? { nestedContentHtml: serializeOuter(node) } : {}) });
      column += columnSpan; columns = Math.max(columns,column);
    }
    rows.push({ row: index+1, cells });
  }
  return { rows, columns };
}

export function docxStructureBlocks(html) {
  let tableIndex=0;
  return parseFragment(html).childNodes.filter(n=>n.tagName && n.tagName !== "img").map((node,index) => {
    const text = serializeOuter(node), readable = nodeText(node).trim();
    const block = { id: node.tagName === "table" ? `table-${++tableIndex}` : `block-${index+1}`,
      kind: node.tagName === "table" ? "table" : /^h[1-6]$/.test(node.tagName) ? "heading" : ["ul", "ol"].includes(node.tagName) ? "list" : "paragraph",
      contentType: "text/html", text, readableCharacters: [...readable].length,
      replacementCharacters: (readable.match(/\uFFFD/g) || []).length };
    if (block.kind === "table") {
      const parsed = parseTableRows(text);
      block.table = { rows: parsed.rows.length, columns: parsed.columns,
        hasSpans: parsed.rows.some(r=>r.cells.some(c=>c.rowSpan > 1 || c.columnSpan > 1)) };
    }
    return block;
  });
}
