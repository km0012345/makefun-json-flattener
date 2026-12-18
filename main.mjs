import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Input/output dirs come from the grader env, falling back to /input, /output.
const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const rows = JSON.parse(readFileSync(inDir + '/' + name, 'utf8'));

// Quote exactly when a field holds a comma, quote, LF or CR; double quotes.
const NEEDS_QUOTE = /[",\n\r]/;
const ARRAY_NEEDS_QUOTE = /[",]/; // JSON.stringify text holds no literal LF/CR
const esc = (s) => (NEEDS_QUOTE.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s);
const escArray = (s) =>
  ARRAY_NEEDS_QUOTE.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;

// A cache tree of key paths: each node remembers its dotted column name and
// column index, so repeated shapes never rebuild or re-hash a column name.
// Null-prototype maps keep keys like "__proto__" and "constructor" safe.
// Cells are stored flat as (column index, escaped text) pairs per row.
const cols = [];
const colIdx = Object.create(null);
const idxs = [];
const cells = [];
const starts = [0];
const root = { n: '', i: -1, k: Object.create(null) };

function walk(obj, node) {
  const kids = node.k;
  for (const key in obj) {
    let child = kids[key];
    if (child === undefined) {
      child = { n: node.n ? node.n + '.' + key : key, i: -1, k: Object.create(null) };
      kids[key] = child;
    }
    const v = obj[key];
    const t = typeof v;
    let cell;
    if (t === 'string') cell = esc(v);
    else if (t !== 'object') cell = '' + v; // number or boolean, JSON form
    else if (v === null) cell = '';
    else if (Array.isArray(v)) cell = escArray(JSON.stringify(v));
    else {
      walk(v, child); // nested plain object; an empty one names no column
      continue;
    }
    let i = child.i;
    if (i < 0) {
      // A dotted key and the same nested path share one column.
      i = colIdx[child.n];
      if (i === undefined) {
        i = cols.length;
        colIdx[child.n] = i;
        cols.push(child.n);
      }
      child.i = i;
    }
    idxs.push(i);
    cells.push(cell);
  }
}
for (let r = 0; r < rows.length; r++) {
  walk(rows[r], root);
  starts.push(idxs.length);
}

// Header order is JavaScript's default string sort (UTF-16 code units).
const sorted = cols.slice().sort();
const ncol = cols.length;
const pos = Object.create(null);
for (let i = 0; i < ncol; i++) pos[sorted[i]] = i;
for (let j = 0; j < idxs.length; j++) idxs[j] = pos[cols[idxs[j]]];

const commaStr = ','.repeat(ncol);
const commaCache = new Array(ncol + 1);
commaCache[0] = '';
const commas = (k) => commaCache[k] ?? (commaCache[k] = commaStr.slice(0, k));

const out = new Array(rows.length + 1);
out[0] = sorted.map(esc).join(',');
// Sparse rows are built from comma runs between their few cells; dense rows
// fill a full array and join it.
const sparse = ncol > 32 || idxs.length < rows.length * ncol * 0.7;
for (let r = 0; r < rows.length; r++) {
  const a = starts[r];
  const b = starts[r + 1];
  if (!sparse) {
    const row = new Array(ncol);
    for (let j = a; j < b; j++) row[idxs[j]] = cells[j];
    out[r + 1] = row.join(',');
    continue;
  }
  // Insertion-sort this row's few cells by column position.
  for (let j = a + 1; j < b; j++) {
    const iv = idxs[j];
    const cv = cells[j];
    let k = j - 1;
    while (k >= a && idxs[k] > iv) {
      idxs[k + 1] = idxs[k];
      cells[k + 1] = cells[k];
      k--;
    }
    idxs[k + 1] = iv;
    cells[k + 1] = cv;
  }
  if (a === b) {
    out[r + 1] = commas(ncol > 0 ? ncol - 1 : 0);
    continue;
  }
  let s = '';
  let prev = -1;
  for (let j = a; j < b; j++) {
    const p = idxs[j];
    s += commas(prev < 0 ? p : p - prev) + cells[j];
    prev = p;
  }
  out[r + 1] = s + commas(ncol - 1 - prev);
}

const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
writeFileSync(outDir + '/' + outName, out.join('\n') + '\n');
