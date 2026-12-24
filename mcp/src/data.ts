import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parquetReadObjects } from "hyparquet";
import * as z from "zod/v4";

/**
 * The data layer. It reads the files the pipeline committed to site/data/,
 * checks them, and hands the rest of the server rows it can trust: every
 * string is one the manifest declared, every number is in range, and every
 * count from 1 to 9 is already gone.
 *
 * Nothing here opens a socket. The only inputs are files in one directory.
 */

/** The environment variable that points the server at another copy of the data. */
export const ENV_DATA_DIR = "NOISE_BASELINE_DATA_DIR";

/**
 * The smallest count the server will publish. This is the server's own
 * floor: a manifest may raise it and cannot lower it.
 */
export const MIN_CELL_FLOOR = 10;

/** No published file is near this. A file that is, is not one of ours. */
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_ROWS = 200_000;

/** A problem with the data files. The message is a sentence the model can pass on. */
export class DataError extends Error {
  override name = "DataError";
}

// ---- where the data is -----------------------------------------------------

/** site/data/ in the repository or the installed package: two levels up from both src/ and dist/. */
export const SHIPPED_DATA_DIR = fileURLToPath(new URL("../../site/data/", import.meta.url));

/**
 * The data directory. An override has to be an absolute path, or one starting
 * with ~/: a server's working directory is whatever the client started it in,
 * so a relative path would mean a different place in every client.
 */
export function dataDir(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  const override = env[ENV_DATA_DIR];
  if (override === undefined || override === "") return SHIPPED_DATA_DIR;
  if (override.includes("\0")) throw new DataError(`${ENV_DATA_DIR} is not a usable path.`);
  const expanded = override === "~" ? home : override.startsWith("~/") ? join(home, override.slice(2)) : override;
  if (!isAbsolute(expanded)) {
    throw new DataError(`${ENV_DATA_DIR} has to be an absolute path, or start with ~/. It is ${JSON.stringify(override)}.`);
  }
  return resolve(expanded);
}

// ---- the manifest ----------------------------------------------------------

/** Text from the files that ends up in a result: one line, printable, bounded. */
const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => value.replace(/\p{Cc}+/gu, " ").trim());
/** Text that is passed on exactly as written, so anything unprintable is refused instead of cleaned. */
const verbatim = (max: number) => z.string().min(1).max(max).regex(/^\P{Cc}+$/u, "control characters");
/** Keys and names that become enum values in the tool schemas. Kept to a narrow alphabet for that reason. */
const key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const eraKey = z.string().regex(/^[a-z0-9][a-z0-9-]{0,19}$/);
const properName = z.string().regex(/^[A-Z][A-Za-z' .-]{0,39}$/);
const channelName = z.string().regex(/^[A-Z][A-Za-z -]{0,29}$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const year = z.number().int().min(1990).max(2200);

const manifestSchema = z.object({
  data_through: isoDate,
  last_complete_year: year,
  min_cell: z.number().int().min(1).max(1000),
  attribution: z.array(verbatim(400)).min(1).max(6),
  requests: z.object({ first_opened: z.string().regex(/^\d{4}-\d{2}-\d{2}/) }),
  categories: z
    .array(z.object({ key, label: text(120), types: z.array(text(120)).max(20), note: text(600) }))
    .min(1)
    .max(20),
  channels: z.array(channelName).min(1).max(10),
  dayparts: z
    .array(z.object({ key, label: text(80), hours: z.array(z.number().int().min(0).max(23)).max(24) }))
    .min(1)
    .max(8),
  eras: z.array(z.object({ key: eraKey, label: text(120) })).min(1).max(6),
  areas: z.array(properName).min(1).max(60),
  tables: z
    .array(z.object({ name: key, sha256: z.string().regex(/^[0-9a-f]{64}$/), bytes: z.number().int().min(0) }))
    .max(40),
});

/** The name the data uses for requests the city published without a local area. */
export const UNKNOWN_AREA = "Unknown";

export interface Category {
  key: string;
  label: string;
  types: string[];
  note: string;
}

export interface Manifest {
  dataThrough: string;
  lastCompleteYear: number;
  firstYear: number;
  lastYear: number;
  /** The floor in force: the larger of the manifest's and the server's. */
  minCell: number;
  attribution: string[];
  categories: Category[];
  channels: string[];
  dayparts: { key: string; label: string; hours: number[] }[];
  eras: { key: string; label: string }[];
  /** The local areas, alphabetical, without "Unknown". */
  areas: string[];
  /** The same, with "Unknown" last when the data has it. */
  areasWithUnknown: string[];
  checksums: Map<string, string>;
}

function unique(values: string[], what: string): void {
  if (new Set(values).size !== values.length) throw new DataError(`manifest.json lists the same ${what} twice.`);
}

function readJson(dir: string, name: string): unknown {
  const path = join(dir, name);
  let raw: string;
  try {
    if (statSync(path).size > MAX_FILE_BYTES) throw new DataError(`${name} is larger than any file this project publishes.`);
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw new DataError(`Cannot read ${name} in the data directory ${dir}. Check ${ENV_DATA_DIR}, or reinstall.`);
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new DataError(`${name} in the data directory is not JSON.`);
  }
}

function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join(".") || "(top level)"}: ${issue.message}` : "unknown problem";
}

export function readManifest(dir: string): Manifest {
  const parsed = manifestSchema.safeParse(readJson(dir, "manifest.json"));
  if (!parsed.success) throw new DataError(`manifest.json is not what this server expects (${describeIssue(parsed.error)}).`);
  const m = parsed.data;
  unique(m.categories.map((c) => c.key), "category");
  unique(m.areas, "area");
  unique(m.channels, "channel");
  unique(m.dayparts.map((d) => d.key), "part of the day");
  unique(m.eras.map((e) => e.key), "era");
  const firstYear = Number(m.requests.first_opened.slice(0, 4));
  const lastYear = Number(m.data_through.slice(0, 4));
  if (firstYear > lastYear || m.last_complete_year > lastYear) throw new DataError("manifest.json has its years out of order.");
  const areas = m.areas.filter((area) => area !== UNKNOWN_AREA).sort((a, b) => a.localeCompare(b, "en"));
  return {
    dataThrough: m.data_through,
    lastCompleteYear: m.last_complete_year,
    firstYear,
    lastYear,
    minCell: Math.max(MIN_CELL_FLOOR, m.min_cell),
    attribution: m.attribution,
    categories: m.categories,
    channels: m.channels,
    dayparts: m.dayparts,
    eras: m.eras,
    areas,
    areasWithUnknown: m.areas.includes(UNKNOWN_AREA) ? [...areas, UNKNOWN_AREA] : areas,
    checksums: new Map(m.tables.map((table) => [table.name, table.sha256])),
  };
}

// ---- the tables ------------------------------------------------------------

/** The dimensions a request count can be broken down by. */
export type Dim = "year" | "area" | "daypart" | "month" | "channel" | "hour" | "day_of_week" | "era";

/**
 * One cell of a published table. `n` is null when the count is withheld:
 * the file said so, or the count was from 1 to 9 and the file did not.
 */
export interface Cell {
  category: string;
  n: number | null;
  year?: number;
  area?: string;
  daypart?: string;
  month?: number;
  channel?: string;
  hour?: number;
  day_of_week?: number;
  era?: string;
}

export interface AreaFacts {
  area: string;
  population: number;
  dwellingsOccupied: number;
  renterShare: number | null;
  apartmentShare: number | null;
  highriseShare: number | null;
  singleDetachedShare: number | null;
}

/**
 * The request tables the server reads, and the dimensions each one has,
 * coarsest first. The column for day_of_week is `dow`. A table marked
 * optional is read when the manifest lists it: the two here are coarser
 * copies of city_month_channel, added so fewer cells are withheld.
 */
export const REQUEST_TABLES = [
  { name: "area_year", dims: ["area", "year"], optional: false },
  { name: "type_year", dims: ["year"], optional: false },
  { name: "city_year_month", dims: ["year", "month"], optional: true },
  { name: "city_year_channel", dims: ["year", "channel"], optional: true },
  { name: "city_year_dow", dims: ["year", "day_of_week", "daypart"], optional: false },
  { name: "city_month_channel", dims: ["year", "month", "channel"], optional: false },
  { name: "city_year_hour", dims: ["year", "hour", "channel"], optional: false },
  { name: "area_year_daypart", dims: ["area", "year", "daypart"], optional: false },
  { name: "area_era_hour", dims: ["area", "era", "hour"], optional: false },
] as const satisfies readonly { name: string; dims: readonly Dim[]; optional: boolean }[];

export type RequestTable = (typeof REQUEST_TABLES)[number]["name"];

export interface Tables {
  /** A table the manifest does not list is absent, not empty: an empty table would answer zero. */
  requests: Partial<Record<RequestTable, Cell[]>>;
  facts: Map<string, AreaFacts>;
}

/** A table that has to be there. */
export function requestTable(tables: Tables, name: RequestTable): Cell[] {
  const cells = tables.requests[name];
  if (!cells) throw new DataError(`The data directory has no ${name}.parquet.`);
  return cells;
}

/**
 * The minimum cell rule, applied to one count. The files already withhold
 * counts from 1 to 9; this does it again, so that a file which does not is
 * still not published. Zero is a count the rule allows.
 */
export function gate(n: number | null, minCell: number): number | null {
  if (n === null) return null;
  return n > 0 && n < minCell ? null : n;
}

class RowError extends Error {}

function integer(value: unknown, min: number, max: number, column: string): number {
  // hyparquet returns 64-bit columns as bigint. The published files have none, but a regenerated one might.
  const n = typeof value === "bigint" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new RowError(column);
  return n;
}

function member(value: unknown, allowed: ReadonlySet<string>, column: string): string {
  if (typeof value !== "string" || !allowed.has(value)) throw new RowError(column);
  return value;
}

function share(value: unknown, column: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !(value >= 0 && value <= 1)) throw new RowError(column);
  return value;
}

async function readRows(dir: string, name: string, manifest: Manifest): Promise<Record<string, unknown>[]> {
  // The file name is built from a name in this source file, never from the manifest or a tool argument.
  const file = `${name}.parquet`;
  const path = join(dir, file);
  let bytes: Buffer;
  try {
    if ((await stat(path)).size > MAX_FILE_BYTES) throw new DataError(`${file} is larger than any file this project publishes.`);
    bytes = await readFile(path);
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw new DataError(`Cannot read ${file} in the data directory ${dir}. Check ${ENV_DATA_DIR}, or reinstall.`);
  }
  const expected = manifest.checksums.get(name);
  if (expected === undefined) throw new DataError(`manifest.json does not list ${file}.`);
  if (createHash("sha256").update(bytes).digest("hex") !== expected) {
    throw new DataError(`${file} does not match its checksum in manifest.json. The data directory is half written or has been changed.`);
  }
  let rows: Record<string, unknown>[];
  try {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    rows = await parquetReadObjects({ file: buffer });
  } catch {
    throw new DataError(`${file} is not a Parquet file this server can read.`);
  }
  if (rows.length > MAX_ROWS) throw new DataError(`${file} has more rows than any file this project publishes.`);
  return rows;
}

function eachRow<T>(file: string, rows: Record<string, unknown>[], convert: (row: Record<string, unknown>) => T): T[] {
  return rows.map((row, index) => {
    try {
      return convert(row);
    } catch (error) {
      if (!(error instanceof RowError)) throw error;
      // The value itself stays out of the message: it is text from a file, and the message goes to a model.
      console.error(`noise-baseline: ${file}.parquet row ${index}, column ${error.message}:`, JSON.stringify(row[error.message] ?? null).slice(0, 80));
      throw new DataError(`${file}.parquet has a value in column "${error.message}" that the manifest does not allow (row ${index}).`);
    }
  });
}

export async function readTables(dir: string, manifest: Manifest): Promise<Tables> {
  const allowed = {
    category: new Set(manifest.categories.map((c) => c.key)),
    area: new Set(manifest.areasWithUnknown),
    daypart: new Set(manifest.dayparts.map((d) => d.key)),
    channel: new Set(manifest.channels),
    era: new Set(manifest.eras.map((e) => e.key)),
  };
  const requests: Partial<Record<RequestTable, Cell[]>> = {};
  await Promise.all(
    REQUEST_TABLES.map(async ({ name, dims, optional }) => {
      if (optional && !manifest.checksums.has(name)) return;
      const has = (dim: Dim): boolean => (dims as readonly Dim[]).includes(dim);
      requests[name] = eachRow(name, await readRows(dir, name, manifest), (row) => {
        const cell: Cell = { category: member(row.category, allowed.category, "category"), n: null };
        if (has("year")) cell.year = integer(row.year, 1990, 2200, "year");
        if (has("area")) cell.area = member(row.area, allowed.area, "area");
        if (has("daypart")) cell.daypart = member(row.daypart, allowed.daypart, "daypart");
        if (has("month")) cell.month = integer(row.month, 1, 12, "month");
        if (has("channel")) cell.channel = member(row.channel, allowed.channel, "channel");
        if (has("hour")) cell.hour = integer(row.hour, 0, 23, "hour");
        if (has("day_of_week")) cell.day_of_week = integer(row.dow, 1, 7, "dow");
        if (has("era")) cell.era = member(row.era, allowed.era, "era");
        // Withheld if the file says so, if there is no number, or if the number is one the rule forbids.
        const withheld = row.suppressed === true || row.n === null || row.n === undefined;
        cell.n = withheld ? null : gate(integer(row.n, 0, 100_000_000, "n"), manifest.minCell);
        return cell;
      });
    }),
  );
  const areas = new Set(manifest.areas);
  const facts = new Map(
    eachRow("area_facts", await readRows(dir, "area_facts", manifest), (row): AreaFacts => ({
      area: member(row.area, areas, "area"),
      population: integer(row.population, 1, 100_000_000, "population"),
      dwellingsOccupied: integer(row.dwellings_occupied, 0, 100_000_000, "dwellings_occupied"),
      renterShare: share(row.renter_share, "renter_share"),
      apartmentShare: share(row.apartment_share, "apartment_share"),
      highriseShare: share(row.highrise_share, "highrise_share"),
      singleDetachedShare: share(row.single_detached_share, "single_detached_share"),
    })).map((fact) => [fact.area, fact]),
  );
  return { requests, facts };
}

// ---- the findings ----------------------------------------------------------

const count = z.number().int().min(0).max(100_000_000);
const fraction = z.number().min(-100).max(100);
const window = z.tuple([year, year]);
const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const areaRow = z.object({
  area: properName,
  noise: count,
  per_1000_residents: z.number().min(0).max(100_000),
  rank_per_other: z.number().int().min(1).max(60),
});
const ratio = z.object({ irr: z.number().min(0).max(1000), low: z.number().min(0).max(1000), high: z.number().min(0).max(1000) });

/** Only the fields the findings tool states. Everything else in findings.json is ignored. */
const findingsSchema = z.object({
  channel: z.object({
    first_web_month: yearMonth,
    noise_2016: count,
    noise_2019: count,
    noise_change_2016_2019: fraction,
    phone_email_change_2016_2019: fraction,
    night_share_of_rise: fraction,
  }),
  relabel: z.object({
    general_2023: count,
    general_2024: count,
    general_change: fraction,
    construction_2023: count,
    construction_2024: count,
    construction_change: fraction,
    noise_change: fraction,
  }),
  hours: z.object({
    window,
    phone_night_share: fraction,
    online_night_share: fraction,
    night_share_early: fraction,
    night_share_late: fraction,
    early_window: window,
    early_night_requests: count,
    early_requests: count,
  }),
  areas: z.object({
    window,
    rows: z.array(z.object({ area: properName })).min(1).max(60),
    city_per_1000_residents: z.number().min(0).max(100_000),
    top_raw: areaRow,
    top_rate: areaRow,
  }),
  models: z.object({
    window,
    areas: z.number().int().min(1).max(60),
    explained_main: fraction,
    within_permits: ratio,
  }),
});

export type Findings = z.infer<typeof findingsSchema>;

export function readFindings(dir: string, manifest: Manifest): Findings {
  const parsed = findingsSchema.safeParse(readJson(dir, "findings.json"));
  if (!parsed.success) throw new DataError(`findings.json is not what this server expects (${describeIssue(parsed.error)}).`);
  const known = new Set(manifest.areas);
  for (const row of [parsed.data.areas.top_raw, parsed.data.areas.top_rate]) {
    if (!known.has(row.area)) throw new DataError("findings.json names an area the manifest does not list.");
  }
  return parsed.data;
}

// ---- one object for the life of the process --------------------------------

/**
 * The manifest is read when the server starts, because the tool schemas are
 * built from it. The tables and the findings are read once, when a tool
 * first needs them.
 */
export class Dataset {
  readonly manifest: Manifest;
  #tables: Promise<Tables> | undefined;
  #findings: Findings | undefined;

  constructor(readonly dir: string) {
    this.manifest = readManifest(dir);
  }

  tables(): Promise<Tables> {
    this.#tables ??= readTables(this.dir, this.manifest);
    return this.#tables;
  }

  findings(): Findings {
    this.#findings ??= readFindings(this.dir, this.manifest);
    return this.#findings;
  }
}
