import { createHash } from "node:crypto";

const normalize = value => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
const grams = value => new Set(Array.from({length: value.length - 1}, (_,i) => value.slice(i,i+2)));
function similarity(term, value) {
  if (!term || !value) return 0;
  if (value.includes(term)) return 1;
  if (term.length < 3) return 0;
  const a=grams(term), b=grams(value);
  const shared=[...a].filter(g=>b.has(g)).length;
  return shared/a.size >= .45 ? shared/a.size * .65 : 0;
}
export function projectResource(row) {
  return {
    id:row.id, filename:String(row.filename).slice(0,240),
    summary:row.summaryReviewRequired ? "" : String(row.summary ?? "").slice(0,700),
    keywords:(row.keywords ?? []).slice(0,12).map(x=>String(x).slice(0,60)),
    format:String(row.filename).split(".").at(-1)?.toLowerCase() ?? "",
  };
}
export function fingerprint(row) {
  return createHash("sha256").update(JSON.stringify(row)).digest("hex");
}
export function retrieve(rows, terms, { fuzzy=false, all=false, format, limit=6 }={}) {
  const needles=[...new Set(terms.map(normalize).filter(Boolean))];
  if (!needles.length) return { rows:[], total:0 };
  const matches=[];
  for (const row of rows) {
    if(format && row.format !== format) continue;
    const fields=[[row.filename, 4], ...row.keywords.map(word=>[word,3]),[row.summary,2]];
    const scores=needles.map(term=>Math.max(...fields.map(([value,weight])=>{
      const v=normalize(value);
      return (v.includes(term) ? 1 : fuzzy ? similarity(term,v) : 0)*weight;
    })));
    if (all ? scores.every(Boolean) : scores.some(Boolean)) matches.push({row, score:scores.reduce((a,b)=>a+b,0)});
  }
  matches.sort((a,b)=>b.score-a.score);
  return {rows:matches.slice(0,limit).map(x=>x.row),total:matches.length};
}
