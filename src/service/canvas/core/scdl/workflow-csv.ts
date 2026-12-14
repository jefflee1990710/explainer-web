// Parse quoted commas, embedded newlines and doubled quotes without evaluating cells.
export function parseWorkflowCsv(csv: string, names: string[]) {
  if (!names.length && !csv.trim()) return [new Map<string,string>()];
  if (csv.length > 250_000) throw Error('CSV exceeds 250k characters');
  const rows: string[][] = [];
  let row: string[] = [], value = '', quoted = false, closed = false;
  csv = csv.replace(/^\uFEFF/, '');
  for (let i = 0; i <= csv.length; i++) {
    const ch = csv[i] ?? '\n';
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (csv[i+1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ',' || ch === '\r' || ch === '\n') {
      row.push(value);
      value = ''; closed = false;
      if (ch !== ',') {
        if (i < csv.length || row.length > 1 || row[0]) rows.push(row);
        if (rows.length > 101) throw Error('Maximum 100 CSV rows');
        row = [];
        if (ch === '\r' && csv[i+1] === '\n') i++;
      }
    } else if (closed || (ch === '"' && value)) throw Error('Invalid CSV quotes');
    else if (ch === '"') quoted = true;
    else value += ch;
  }
  if (quoted) throw Error('Unclosed CSV quote');
  const header = rows.shift()?.map(s=>s.trim());
  if (!header || !rows.length || header.length !== names.length || names.some(n=>!header.includes(n))) {
    throw Error(`Expected CSV header and data: ${names.join(',')}`);
  }
  return rows.map((cells, i) => {
    if (cells.length !== header.length) throw Error(`CSV row ${i+2}: wrong column count`);
    return new Map(header.map((key,j)=>[key,cells[j]]));
  });
}
