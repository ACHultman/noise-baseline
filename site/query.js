// A query is a small object. It is turned into SQL text, which the page shows, and it is run
// here over the rows of one published Parquet file. The two are kept honest by a test that
// runs every SQL statement the page shows in DuckDB and compares the answers.

export const MIN_CELL = 10;

const literal = (v) => (typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`);

function condition(c) {
  if (c.op === "=") return `${c.col} = ${literal(c.value)}`;
  if (c.op === "between") return `${c.col} between ${literal(c.lo)} and ${literal(c.hi)}`;
  if (c.op === "in") return `${c.col} in (${c.values.map(literal).join(", ")})`;
  if (c.op === "<>") return `${c.col} <> ${literal(c.value)}`;
  throw new Error(`unknown operator ${c.op}`);
}

function matches(row, c) {
  const v = row[c.col];
  if (c.op === "=") return v === c.value;
  if (c.op === "between") return v >= c.lo && v <= c.hi;
  if (c.op === "in") return c.values.includes(v);
  if (c.op === "<>") return v !== c.value;
  throw new Error(`unknown operator ${c.op}`);
}

/**
 * spec: { table, where: [conditions], group: [columns] }   sums n over the groups
 *   or  { table, where: [conditions], columns: [columns] } plain rows
 */
export function toSql(spec, baseUrl) {
  const from = `from '${baseUrl}${spec.table}.parquet'`;
  const where = spec.where?.length ? `\nwhere ${spec.where.map(condition).join("\n  and ")}` : "";
  if (spec.columns) {
    return `select ${spec.columns.join(", ")}\n${from}${where}\norder by ${spec.columns[0]}`;
  }
  const keys = spec.group.length ? spec.group.join(", ") + ", " : "";
  const tail = spec.group.length ? `\ngroup by ${spec.group.join(", ")}\norder by ${spec.group.join(", ")}` : "";
  return `select ${keys}sum(n) as n, count(*) filter (where suppressed) as withheld\n${from}${where}${tail}`;
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function run(spec, rows) {
  const kept = spec.where?.length ? rows.filter((r) => spec.where.every((c) => matches(r, c))) : rows;
  if (spec.columns) {
    const out = kept.map((r) => Object.fromEntries(spec.columns.map((c) => [c, r[c]])));
    out.sort((a, b) => compare(a[spec.columns[0]], b[spec.columns[0]]));
    return out;
  }
  const groups = new Map();
  for (const r of kept) {
    const key = JSON.stringify(spec.group.map((g) => r[g]));
    let g = groups.get(key);
    if (!g) {
      g = Object.fromEntries(spec.group.map((c) => [c, r[c]]));
      g.n = null;
      g.withheld = 0;
      groups.set(key, g);
    }
    if (r.suppressed) g.withheld += 1;
    else if (r.n !== null && r.n !== undefined) g.n = (g.n ?? 0) + r.n;
  }
  const out = [...groups.values()];
  for (const g of out) {
    // The files hold no count from 1 to 9. If one ever appears in a result, do not show it.
    if (g.n !== null && g.n > 0 && g.n < MIN_CELL) {
      g.n = null;
      g.withheld += 1;
    }
  }
  if (!spec.group.length && !out.length) out.push({ n: null, withheld: 0 });
  out.sort((a, b) => {
    for (const c of spec.group) {
      const d = compare(a[c], b[c]);
      if (d) return d;
    }
    return 0;
  });
  return out;
}
