import { parseFragment } from "parse5";
import { docxStructureBlocks, parseTableRows } from "./document-structure.mjs";
import { DocumentTextError } from "./document-text.mjs";

const escape = text => text.replace(/([\\`*_[\]{}<>!#|])/g,"\\$1");
export const markdownCellText = text => escape(text).replace(/\r\n?|\n/g," ↵ ");
const line = values => `|${values.join("|")}|`;

// Column labels are synthetic; the first source row is never promoted to a
// header. Arrow markers intentionally simplify, rather than reproduce, spans.
export function markdownTable(table, startRow = 1, endRow = table.grid.length) {
  return [
    "列名为编号；←/↑为合并延续，↵为格内换行。",
    line(Array.from({length:table.columns},(_,i)=>`列${i+1}`)),
    line(Array(table.columns).fill("---")),
    ...table.grid.slice(startRow-1,endRow).map(row=>line(row.map(markdownCellText))),
  ].join("\n");
}

function textWithBoundaries(node) {
  if (node.nodeName === "#text") return node.value;
  if (node.tagName === "br") return "\n";
  const children = (node.childNodes || []).filter(n=>!["script","style"].includes(n.tagName));
  return children.map(textWithBoundaries).join(node.tagName === "tr" ? " / " : "") +
    (["p","li","tr"].includes(node.tagName) ? "\n" : "");
}

function markdownNode(node, depth = 0) {
  if (node.nodeName === "#text") return escape(node.value);
  if (["script","style","img"].includes(node.tagName)) return "";
  const children = node.childNodes || [];
  if (["ul","ol"].includes(node.tagName)) {
    const start = Number(node.attrs?.find(a=>a.name === "start")?.value || 1);
    return children.filter(n=>n.tagName === "li").map((li,i)=>
      `${"  ".repeat(depth)}${node.tagName === "ol" ? `${start+i}.` : "-"} ${
        (li.childNodes||[]).map(n=>markdownNode(n,depth+1)).join("").trim()}`).join("\n")+"\n";
  }
  const inner = children.map(n=>markdownNode(n,depth)).join("");
  if (node.tagName === "br") return "\n";
  if (/^h[1-6]$/.test(node.tagName || "")) return `${"#".repeat(Number(node.tagName[1]))} ${inner.trim()}\n\n`;
  if (node.tagName === "blockquote") return inner.trim().split("\n").map(l=>`> ${l}`).join("\n")+"\n\n";
  if (node.tagName === "p") return `${inner.trim()}\n\n`;
  if (node.tagName === "strong") return inner.trim() ? `**${inner}**` : "";
  if (node.tagName === "em") return inner.trim() ? `*${inner}*` : "";
  return inner;
}

export function documentMarkdownBlocks(html) {
  let totalCells = 0;
  return docxStructureBlocks(html).map(source=>{
    const {text: sourceHtml, ...section} = source;
    section.contentType = "text/markdown";
    if (source.kind !== "table") return {...section,text:markdownNode(parseFragment(sourceHtml)).trim()};
    const parsed = parseTableRows(sourceHtml);
    totalCells += parsed.rows.length * parsed.columns;
    if (totalCells > 100000) throw new DocumentTextError("DOCUMENT_TABLE_TOO_LARGE");
    const grid = Array.from({length:parsed.rows.length},()=>Array(parsed.columns).fill(""));
    let nested = false;
    const rows = parsed.rows.map(row=>({row:row.row,cells:row.cells.map(cell=>{
      const {nestedContentHtml,header,...origin} = cell;
      if (nestedContentHtml) {
        nested = true;
        origin.text = textWithBoundaries(parseFragment(nestedContentHtml)).trim();
      }
      grid[cell.row-1][cell.column-1] = origin.text;
      for(let r=cell.row-1;r<Math.min(grid.length,cell.row-1+cell.rowSpan);r++)
        for(let c=cell.column-1;c<Math.min(parsed.columns,cell.column-1+cell.columnSpan);c++)
          if(r!==cell.row-1||c!==cell.column-1)grid[r][c] = r===cell.row-1 ? "←" : "↑";
      return origin;
    })}));
    // tableData stays inside task memory; tools expose Markdown, never this grid
    // plus per-cell JSON or the intermediate parser HTML.
    const tableData = {rows,columns:parsed.columns,grid};
    return {...section,text:markdownTable(tableData),tableData,
      table:{...section.table,representation:"simplified-markdown",...(nested?{nestedFlattened:true}:{})}};
  });
}
