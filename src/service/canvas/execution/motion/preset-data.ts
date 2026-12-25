export type Datum = { label: string; value: number; display: string };

function invalid(): never {
  throw new Error('Use 1–40 chart rows with a label and a finite decimal value (CSV or JSON).');
}

function datum(name: unknown, raw: unknown): Datum {
  if (typeof name !== 'string' && typeof name !== 'number') invalid();
  if (typeof raw !== 'number' && typeof raw !== 'string') invalid();
  const label = String(name).trim(), display = String(raw).trim();
  if (label.length > 120 || display.length > 40 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%?$/i.test(display)) invalid();
  const value = Number(display.replace(/%$/, ''));
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) invalid();
  return { label, value, display };
}

function jsonRows(data: unknown): Datum[] {
  if (Array.isArray(data)) return data.map(row => {
    if (Array.isArray(row)) return row.length === 2 ? datum(row[0], row[1]) : invalid();
    if (row && typeof row === 'object') return datum(row.label ?? row.name, row.value);
    return datum('', row);
  });
  if (!data || typeof data !== 'object') invalid();
  const obj = data as Record<string, unknown>;
  if (Array.isArray(obj.labels) && Array.isArray(obj.values)) {
    const values = obj.values;
    if (obj.labels.length !== values.length) invalid();
    return obj.labels.map((name, i) => datum(name, values[i]));
  }
  if ('value' in obj && ('label' in obj || 'name' in obj)) return [datum(obj.label ?? obj.name, obj.value)];
  return Object.entries(obj).map(([name, value]) => datum(name, value));
}

// Only skip a recognizable header; malformed rows must not silently disappear.
export function chartRows(data: string): Datum[] {
  if (data.length > 16384) invalid();
  let rows: Datum[];
  if (data.startsWith('{') || data.startsWith('[')) rows = jsonRows(JSON.parse(data));
  else {
    const lines = data.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
    if (/^(?:label|name|category|標籤|名稱)\s*,\s*(?:value|amount|數值|值)$/i.test(lines[0])) lines.shift();
    rows = lines.map(line => {
      const match = /^(?:"((?:[^"]|"")*)"|([^",]*))\s*,\s*(?:"([^",]*)"|([^",]*))$/.exec(line);
      if (!match) return datum('', line);
      return datum(match[1]?.replaceAll('""', '"') ?? match[2], match[3] ?? match[4]);
    });
  }
  if (!rows.length || rows.length > 40) invalid();
  return rows;
}
