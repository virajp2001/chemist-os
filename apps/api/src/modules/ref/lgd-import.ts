/**
 * Parser for the district list exported from the Local Government Directory (lgdirectory.gov.in,
 * "Download Directory" → "All Districts of India", CSV). Pure functions, no database access.
 */

export interface LgdDistrict {
  lgdCode: number;
  name: string;
  stateName: string;
}

/** Minimal RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (s: string) =>
  s
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Comparable state name: "THE DADRA & NAGAR HAVELI AND DAMAN & DIU" ≡ "Dadra and Nagar Haveli and Daman and Diu". */
export function stateNameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z ]/g, ' ')
    .replace(/^\s*THE\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Find the district code, district name and state name columns by their header text. */
export function parseLgdDistricts(csv: string): LgdDistrict[] {
  const [header, ...rows] = parseCsv(csv);
  if (!header) throw new Error('LGD import: the file is empty');
  const h = header.map(norm);
  const col = (test: (name: string) => boolean, label: string) => {
    const idx = h.findIndex(test);
    if (idx < 0) throw new Error(`LGD import: no "${label}" column in header: ${header.join(' | ')}`);
    return idx;
  };
  const codeCol = col((n) => n.includes('district') && n.includes('code') && !n.includes('census'), 'District Code');
  const nameCol = col((n) => n.includes('district') && n.includes('name') && !n.includes('local'), 'District Name');
  const stateCol = col((n) => n.includes('state') && n.includes('name') && !n.includes('local'), 'State Name');

  const seen = new Set<number>();
  return rows.map((r, i) => {
    const line = i + 2;
    const lgdCode = Number(r[codeCol]?.trim());
    const name = r[nameCol]?.trim() ?? '';
    const stateName = r[stateCol]?.trim() ?? '';
    if (!Number.isInteger(lgdCode) || lgdCode <= 0) throw new Error(`LGD import: line ${line}: bad district code`);
    if (!name || !stateName) throw new Error(`LGD import: line ${line}: missing district or state name`);
    if (seen.has(lgdCode)) throw new Error(`LGD import: line ${line}: duplicate district code ${lgdCode}`);
    seen.add(lgdCode);
    return { lgdCode, name, stateName };
  });
}

/** Map every LGD state name to a ref.state code; throws listing every name that does not match. */
export function resolveStates(
  districts: LgdDistrict[],
  states: { code: string; name: string }[]
): (LgdDistrict & { stateCode: string })[] {
  const byKey = new Map(states.map((s) => [stateNameKey(s.name), s.code]));
  const unknown = new Set<string>();
  const resolved = districts.map((d) => {
    const stateCode = byKey.get(stateNameKey(d.stateName));
    if (!stateCode) unknown.add(d.stateName);
    return { ...d, stateCode: stateCode ?? '' };
  });
  if (unknown.size > 0) {
    throw new Error(`LGD import: state names not in ref.state: ${[...unknown].sort().join(', ')}`);
  }
  return resolved;
}
