import { DataError, REQUEST_TABLES, UNKNOWN_AREA, gate, requestTable, type Cell, type Dim, type Manifest, type RequestTable, type Tables } from "./data.js";

/**
 * Sums over the published tables. Nothing in this file touches a file or
 * the protocol: it takes rows and returns rows.
 *
 * A sum has two parts and keeps them apart: the total of the cells that
 * were published, and the number of cells that were withheld. The true
 * count is higher than the first by 1 to 9 for each of the second.
 */

/** A mistake in the question that the model can fix. The message says how. */
export class QueryError extends Error {
  override name = "QueryError";
}

/** What `count_requests` can break a count down by. `era` is not offered: it comes with hours by area. */
export const BY = ["year", "area", "daypart", "month", "channel", "hour", "day_of_week"] as const;
export type By = (typeof BY)[number];

export interface Sum {
  /** The total of the published cells. Null if no cell in it was published, or if the total would itself be from 1 to 9. */
  n: number | null;
  cells_withheld: number;
}

export interface Row extends Sum {
  label: string;
  year?: number;
  area?: string;
  daypart?: string;
  month?: number;
  channel?: string;
  hour?: number;
  day_of_week?: number;
  era?: string;
}

export interface CountQuery {
  category: string;
  by: By;
  area?: string | undefined;
  channel?: string | undefined;
  year_from?: number | undefined;
  year_to?: number | undefined;
  per_year?: boolean | undefined;
}

export interface CountResult {
  table: RequestTable;
  dims: Dim[];
  /** The years summed over, or null for hours by area, which are pooled by era. */
  years: { from: number; to: number } | null;
  rows: Row[];
  total: Sum;
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** What is supported, in one place, so every refusal says the same thing. */
export const SUPPORTED = [
  "City-wide (no area): by year, area, daypart, month, channel, hour or day_of_week.",
  "For one area: by year or daypart for any years, or by hour pooled over two eras with no year range.",
  "The channel filter: city-wide only, with by year, month, hour or channel.",
].join(" ");

/** Adds up cells under the minimum cell rule. */
export function sum(cells: Iterable<Cell>, minCell: number): Sum {
  let n = 0;
  let withheld = 0;
  for (const cell of cells) {
    // Cells were gated when the file was read. Gating again costs nothing and does not rely on that.
    const published = gate(cell.n, minCell);
    if (published === null) withheld += 1;
    else n += published;
  }
  return close(n, withheld, minCell);
}

/**
 * The last step of every sum. A total from 1 to 9 is not published either,
 * and counts as one more withheld cell. A sum in which every cell was
 * withheld has no published part, so it is null and not a zero.
 */
export function close(n: number, withheld: number, minCell: number): Sum {
  if (gate(n, minCell) === null) return { n: null, cells_withheld: withheld + 1 };
  if (n === 0 && withheld > 0) return { n: null, cells_withheld: withheld };
  return { n, cells_withheld: withheld };
}

function domain(dim: Dim, manifest: Manifest, years: { from: number; to: number } | null): (string | number)[] {
  switch (dim) {
    case "year":
      return years ? Array.from({ length: years.to - years.from + 1 }, (_, i) => years.from + i) : [];
    case "area":
      return manifest.areasWithUnknown;
    case "daypart":
      return manifest.dayparts.map((d) => d.key);
    case "month":
      return MONTHS.map((_, i) => i + 1);
    case "channel":
      return manifest.channels;
    case "hour":
      return Array.from({ length: 24 }, (_, i) => i);
    case "day_of_week":
      return DAYS.map((_, i) => i + 1);
    case "era":
      return manifest.eras.map((e) => e.key);
  }
}

function labelOf(dim: Dim, value: string | number, manifest: Manifest): string {
  switch (dim) {
    case "month":
      return MONTHS[Number(value) - 1] ?? String(value);
    case "day_of_week":
      return DAYS[Number(value) - 1] ?? String(value);
    case "hour":
      return `${String(value).padStart(2, "0")}:00`;
    case "daypart":
      return manifest.dayparts.find((d) => d.key === value)?.label ?? String(value);
    case "era":
      return manifest.eras.find((e) => e.key === value)?.label ?? String(value);
    case "area":
      return value === UNKNOWN_AREA ? "Unknown (no area published)" : String(value);
    default:
      return String(value);
  }
}

function product(lists: (string | number)[][]): (string | number)[][] {
  return lists.reduce<(string | number)[][]>((acc, list) => acc.flatMap((head) => list.map((value) => [...head, value])), [[]]);
}

function group(cells: Cell[], dims: Dim[], manifest: Manifest, years: { from: number; to: number } | null): { rows: Row[]; total: Sum } {
  // A cell with no row is zero, so every combination starts at zero and the rows fill it in.
  const buckets = new Map<string, { values: (string | number)[]; n: number; withheld: number }>();
  for (const values of product(dims.map((dim) => domain(dim, manifest, years)))) {
    buckets.set(values.join("\u0000"), { values, n: 0, withheld: 0 });
  }
  for (const cell of cells) {
    const bucket = buckets.get(dims.map((dim) => cell[dim]).join("\u0000"));
    if (!bucket) continue;
    const published = gate(cell.n, manifest.minCell);
    if (published === null) bucket.withheld += 1;
    else bucket.n += published;
  }
  const rows = [...buckets.values()].map(({ values, n, withheld }): Row => {
    const row: Row = { label: values.map((value, i) => labelOf(dims[i] ?? "year", value, manifest)).join(", "), ...close(n, withheld, manifest.minCell) };
    dims.forEach((dim, i) => {
      (row as unknown as Record<string, unknown>)[dim] = values[i];
    });
    return row;
  });
  return { rows, total: sum(cells, manifest.minCell) };
}

/**
 * Answers one count question from one table.
 *
 * Table selection: a table can answer if it has every dimension the question
 * groups or filters by. When more than one can, the answer comes from the one
 * that loses the fewest cells to the minimum cell rule, which is usually the
 * coarsest. That is sound because the tables are sums over the same requests:
 * a count withheld in one is withheld, whole or in parts, in any finer one. Hours by area are the exception: they exist in one table only,
 * pooled over two eras.
 */
export function countRequests(query: CountQuery, tables: Tables, manifest: Manifest): CountResult {
  const { category, by, area, channel } = query;
  const yearsGiven = query.year_from !== undefined || query.year_to !== undefined;
  const from = query.year_from ?? manifest.firstYear;
  const to = query.year_to ?? manifest.lastYear;
  if (from > to) throw new QueryError(`year_from (${from}) is after year_to (${to}). Swap them.`);

  if (area !== undefined && by === "area") {
    throw new QueryError('by: "area" lists every area. Drop `area`, or keep it and use by: "year", "daypart" or "hour".');
  }
  if (area !== undefined && (by === "month" || by === "channel" || by === "day_of_week" || channel !== undefined)) {
    throw new QueryError(`Months, channels and days of the week are published city-wide only, not by area. Drop \`area\`, or keep it and use by: "year", "daypart" or "hour" with no channel. ${SUPPORTED}`);
  }

  if (area !== undefined && by === "hour") {
    if (yearsGiven || query.per_year === true) {
      const eras = manifest.eras.map((e) => e.key).join(" and ");
      throw new QueryError(`Hours by area are published only pooled over two eras (${eras}), not by year. Drop year_from, year_to and per_year to get this area's hours for each era, or drop \`area\` for city-wide hours by year.`);
    }
    const dims: Dim[] = ["era", "hour"];
    const cells = requestTable(tables, "area_era_hour").filter((cell) => cell.category === category && cell.area === area);
    return { table: "area_era_hour", dims, years: null, ...group(cells, dims, manifest, null) };
  }

  const years = { from, to };
  const dims: Dim[] = query.per_year === true && by !== "year" ? ["year", by] : [by];
  const needed = new Set<Dim>([...dims, ...(area !== undefined ? (["area"] as const) : []), ...(channel !== undefined ? (["channel"] as const) : [])]);
  let best: CountResult | undefined;
  for (const table of REQUEST_TABLES) {
    const has = table.dims as readonly Dim[];
    const all = tables.requests[table.name];
    if (!all || !has.includes("year") || ![...needed].every((dim) => has.includes(dim))) continue;
    const cells = all.filter(
      (cell) =>
        cell.category === category &&
        (cell.year ?? 0) >= from &&
        (cell.year ?? 0) <= to &&
        (area === undefined || cell.area === area) &&
        (channel === undefined || cell.channel === channel),
    );
    const candidate: CountResult = { table: table.name, dims, years, ...group(cells, dims, manifest, years) };
    if (!best || candidate.total.cells_withheld < best.total.cells_withheld) best = candidate;
  }
  if (!best) {
    throw new QueryError(`No published table has ${[...needed].join(", ")} together. ${SUPPORTED}`);
  }
  return best;
}

// ---- one area ---------------------------------------------------------------

export interface Rates {
  noise_requests: Sum;
  other_requests: Sum;
  population: number;
  /** Null when a count it is built from is withheld in part. */
  noise_per_1000_residents_per_year: number | null;
  noise_per_1000_other_requests: number | null;
  other_requests_per_1000_residents_per_year: number | null;
}

const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;

function rates(noise: Sum, other: Sum, population: number, years: number): Rates {
  // A rate is only as published as its numerator: with a withheld cell in it, the rate is a lower bound of unknown slack.
  const whole = (s: Sum): number | null => (s.cells_withheld === 0 ? s.n : null);
  const n = whole(noise);
  const o = whole(other);
  return {
    noise_requests: noise,
    other_requests: other,
    population,
    noise_per_1000_residents_per_year: n === null ? null : round((n / population / years) * 1000, 2),
    noise_per_1000_other_requests: n === null || o === null || o === 0 ? null : round((n / o) * 1000, 1),
    other_requests_per_1000_residents_per_year: o === null ? null : round((o / population / years) * 1000, 0),
  };
}

export interface AreaProfile {
  area: string;
  years: { from: number; to: number; count: number };
  dwellings_occupied: number;
  census: { renter_share: number | null; apartment_share: number | null; highrise_share: number | null; single_detached_share: number | null };
  rates: Rates;
  city: Rates & { noise_requests_without_area: Sum };
}

/** The default window: the three most recent complete years, the one the report uses. */
export function defaultWindow(manifest: Manifest): { from: number; to: number } {
  return { from: Math.max(manifest.firstYear, manifest.lastCompleteYear - 2), to: manifest.lastCompleteYear };
}

export function areaProfile(area: string, yearFrom: number | undefined, yearTo: number | undefined, tables: Tables, manifest: Manifest): AreaProfile {
  const window = defaultWindow(manifest);
  const from = yearFrom ?? (yearTo !== undefined ? Math.min(window.from, yearTo) : window.from);
  const to = yearTo ?? (yearFrom !== undefined ? Math.max(window.to, yearFrom) : window.to);
  if (from > to) throw new QueryError(`year_from (${from}) is after year_to (${to}). Swap them.`);
  // The profile is built on two categories by name. Without them the sums would be zeros that mean nothing.
  for (const needed of ["noise", "other"]) {
    if (!manifest.categories.some((c) => c.key === needed)) throw new DataError(`The data has no "${needed}" category, so there is no profile to give.`);
  }
  const facts = tables.facts.get(area);
  if (!facts) throw new QueryError(`There are no census figures for ${area}. Call describe_data for the areas that have them.`);

  const inWindow = requestTable(tables, "area_year").filter((cell) => (cell.year ?? 0) >= from && (cell.year ?? 0) <= to);
  const of = (category: string, test: (cellArea: string) => boolean): Sum =>
    sum(inWindow.filter((cell) => cell.category === category && test(cell.area ?? "")), manifest.minCell);
  const count = to - from + 1;
  // The city figure is the sum of the areas that have residents to divide by. Requests with no area are in neither.
  const named = (cellArea: string): boolean => cellArea !== UNKNOWN_AREA && tables.facts.has(cellArea);
  const cityPopulation = [...tables.facts.values()].reduce((total, fact) => total + fact.population, 0);
  return {
    area,
    years: { from, to, count },
    dwellings_occupied: facts.dwellingsOccupied,
    census: {
      renter_share: facts.renterShare,
      apartment_share: facts.apartmentShare,
      highrise_share: facts.highriseShare,
      single_detached_share: facts.singleDetachedShare,
    },
    rates: rates(of("noise", (a) => a === area), of("other", (a) => a === area), facts.population, count),
    city: {
      ...rates(of("noise", named), of("other", named), cityPopulation, count),
      noise_requests_without_area: of("noise", (a) => a === UNKNOWN_AREA),
    },
  };
}
