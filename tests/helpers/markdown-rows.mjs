// Independent reader for assertions on the generated Markdown table wire data.
export function markdownRows(text) {
  return text.split("\n").filter(line=>line.startsWith("|")).slice(2).map(line=>{
    const cells = []; let value = "";
    for(let i=1;i<line.length;i++) {
      if(line[i] === "\\" && i+1 < line.length) value += line[++i];
      else if(line[i] === "|") { cells.push(value); value = ""; }
      else value += line[i];
    }
    return cells;
  });
}
