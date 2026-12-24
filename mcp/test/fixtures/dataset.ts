import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { parquetWriteBuffer } from "hyparquet-writer";

/**
 * A small dataset with the published schema and invented places, written
 * fresh for each test. Exact assertions are made against this, never against
 * site/data/, which is regenerated.
 *
 * The tables agree with each other where a test relies on it: a count that
 * is withheld in one table is withheld, or split into withheld parts, in
 * every table that could answer the same question. The real files have that
 * property because they are sums over the same requests.
 *
 * Some cells are marked `D`, for dirty: a count from 1 to 9 written to the
 * file as a plain number with `suppressed: false`. The pipeline never writes
 * one. The fixture does, to prove the server withholds it anyway.
 */

type Count = number | "S" | { D: number };
const D = (n: number): Count => ({ D: n });

/** [category, ...dimension values, count] */
type Spec = readonly [...(string | number)[], Count];

const AREA_YEAR: Spec[] = [
  ["noise", "Alder", 2021, 40],
  ["noise", "Alder", 2022, 50],
  ["noise", "Alder", 2023, 60],
  ["noise", "Alder", 2024, 30],
  ["noise", "Birch", 2021, "S"],
  ["noise", "Birch", 2022, 12],
  ["noise", "Birch", 2023, D(7)],
  ["noise", "Cedar", 2021, D(3)],
  ["noise", "Cedar", 2022, D(4)],
  ["noise", "Cedar", 2023, D(2)],
  ["noise", "Unknown", 2023, 11],
  ["other", "Alder", 2021, 1000],
  ["other", "Alder", 2022, 1000],
  ["other", "Alder", 2023, 1000],
  ["other", "Alder", 2024, 500],
  ["other", "Birch", 2021, 500],
  ["other", "Birch", 2022, 500],
  ["other", "Birch", 2023, 500],
  ["other", "Cedar", 2021, 200],
  ["other", "Cedar", 2022, 200],
  ["other", "Cedar", 2023, 200],
  ["animal", "Alder", 2023, D(5)],
];

const TYPE_YEAR: Spec[] = [
  ["Noise A", "noise", 2021, 45],
  ["Noise A", "noise", 2022, 66],
  ["Noise A", "noise", 2023, 80],
  ["Noise A", "noise", 2024, 30],
  ["Other X", "other", 2021, 1700],
  ["Other X", "other", 2022, 1700],
  ["Other X", "other", 2023, 1700],
  ["Other X", "other", 2024, 500],
  ["Animal", "animal", 2023, D(5)],
];

const CITY_YEAR_DOW: Spec[] = [
  ["noise", 2022, 6, "night", 66],
  ["noise", 2023, 1, "night", 20],
  ["noise", 2023, 6, "evening", 58],
  ["noise", 2023, 7, "night", "S"],
  ["animal", 2023, 3, "night", D(5)],
];

const CITY_MONTH_CHANNEL: Spec[] = [
  ["noise", 2023, 1, "Phone", 30],
  ["noise", 2023, 1, "Web", 40],
  ["noise", 2023, 2, "Web", D(8)],
  ["noise", 2023, 3, "Phone", "S"],
  ["animal", 2023, 5, "Phone", D(5)],
];

const CITY_YEAR_MONTH: Spec[] = [
  ["noise", 2023, 1, 70],
  ["noise", 2023, 2, D(8)],
  ["noise", 2023, 3, "S"],
  ["animal", 2023, 5, D(5)],
];

const CITY_YEAR_CHANNEL: Spec[] = [
  ["noise", 2023, "Phone", 30],
  ["noise", 2023, "Web", 46],
  ["animal", 2023, "Phone", D(5)],
];

const CITY_YEAR_HOUR: Spec[] = [
  ["noise", 2023, 9, "Phone", 30],
  ["noise", 2023, 23, "Web", 40],
  ["noise", 2023, 2, "Web", D(6)],
  ["animal", 2023, 1, "Phone", D(5)],
];

const AREA_YEAR_DAYPART: Spec[] = [
  ["noise", "Alder", 2021, "night", 40],
  ["noise", "Alder", 2022, "night", 25],
  ["noise", "Alder", 2022, "morning", 25],
  ["noise", "Alder", 2023, "night", 20],
  ["noise", "Alder", 2023, "morning", 15],
  ["noise", "Alder", 2023, "afternoon", 15],
  ["noise", "Alder", 2023, "evening", 10],
  ["noise", "Alder", 2024, "morning", 30],
  ["noise", "Birch", 2021, "night", "S"],
  ["noise", "Birch", 2022, "night", 12],
  ["noise", "Birch", 2023, "night", D(5)],
  ["noise", "Birch", 2023, "morning", D(2)],
  ["noise", "Cedar", 2021, "night", D(3)],
  ["noise", "Cedar", 2022, "night", D(4)],
  ["noise", "Cedar", 2023, "morning", D(2)],
  ["noise", "Unknown", 2023, "evening", 11],
  ["animal", "Alder", 2023, "night", D(5)],
];

const AREA_ERA_HOUR: Spec[] = [
  ["noise", "Alder", "2010-2017", 9, 21],
  ["noise", "Alder", "2018-now", 9, 14],
  ["noise", "Alder", "2018-now", 23, 33],
  ["noise", "Alder", "2018-now", 3, D(4)],
];

const TABLES: { name: string; columns: [string, "STRING" | "INT32"][]; rows: Spec[] }[] = [
  { name: "area_year", columns: [["category", "STRING"], ["area", "STRING"], ["year", "INT32"]], rows: AREA_YEAR },
  { name: "type_year", columns: [["type", "STRING"], ["category", "STRING"], ["year", "INT32"]], rows: TYPE_YEAR },
  { name: "city_year_dow", columns: [["category", "STRING"], ["year", "INT32"], ["dow", "INT32"], ["daypart", "STRING"]], rows: CITY_YEAR_DOW },
  { name: "city_year_month", columns: [["category", "STRING"], ["year", "INT32"], ["month", "INT32"]], rows: CITY_YEAR_MONTH },
  { name: "city_year_channel", columns: [["category", "STRING"], ["year", "INT32"], ["channel", "STRING"]], rows: CITY_YEAR_CHANNEL },
  { name: "city_month_channel", columns: [["category", "STRING"], ["year", "INT32"], ["month", "INT32"], ["channel", "STRING"]], rows: CITY_MONTH_CHANNEL },
  { name: "city_year_hour", columns: [["category", "STRING"], ["year", "INT32"], ["hour", "INT32"], ["channel", "STRING"]], rows: CITY_YEAR_HOUR },
  { name: "area_year_daypart", columns: [["category", "STRING"], ["area", "STRING"], ["year", "INT32"], ["daypart", "STRING"]], rows: AREA_YEAR_DAYPART },
  { name: "area_era_hour", columns: [["category", "STRING"], ["area", "STRING"], ["era", "STRING"], ["hour", "INT32"]], rows: AREA_ERA_HOUR },
];

const AREA_FACTS = [
  { area: "Alder", population: 10000, dwellings_occupied: 5000, renter_share: 0.5, apartment_share: 0.4, highrise_share: 0.2, single_detached_share: 0.3 },
  { area: "Birch", population: 5000, dwellings_occupied: 2000, renter_share: 0.25, apartment_share: 0.1, highrise_share: 0, single_detached_share: 0.7 },
  { area: "Cedar", population: 2000, dwellings_occupied: 900, renter_share: null, apartment_share: 0.05, highrise_share: 0, single_detached_share: 0.9 },
];

export const ATTRIBUTION = [
  "Contains information licensed under the Open Government Licence – Vancouver.",
  "Adapted from Statistics Canada, Census Profile, 2021 Census of Population, and 2021 Census cartographic boundary files. This does not constitute an endorsement by Statistics Canada of this product.",
];

export function manifest(): Record<string, unknown> {
  return {
    data_through: "2024-06-30",
    last_complete_year: 2023,
    min_cell: 10,
    attribution: ATTRIBUTION,
    requests: { first_opened: "2012-01-05 09:00:00" },
    categories: [
      { key: "noise", label: "Noise on private property", types: ["Noise A"], note: "Both noise types together." },
      { key: "other", label: "All other requests", types: [], note: "Every other service request type." },
      { key: "animal", label: "Animal concern", types: ["Animal"], note: "Includes barking, and also bites." },
    ],
    channels: ["Phone", "Web"],
    dayparts: [
      { key: "night", label: "Night, 22:00 to 06:59", hours: [22, 23, 0, 1, 2, 3, 4, 5, 6] },
      { key: "morning", label: "Morning, 07:00 to 11:59", hours: [7, 8, 9, 10, 11] },
      { key: "afternoon", label: "Afternoon, 12:00 to 16:59", hours: [12, 13, 14, 15, 16] },
      { key: "evening", label: "Evening, 17:00 to 21:59", hours: [17, 18, 19, 20, 21] },
    ],
    eras: [
      { key: "2010-2017", label: "2010 to 2017: phone and e-mail" },
      { key: "2018-now", label: "2018 on: web form and app available" },
    ],
    areas: ["Alder", "Birch", "Cedar", "Unknown"],
  };
}

export function findings(): Record<string, unknown> {
  const row = (area: string, noise: number, rate: number, rank: number) => ({ area, noise, per_1000_residents: rate, rank_per_other: rank });
  return {
    channel: {
      first_web_month: "2017-07",
      noise_2016: 2000,
      noise_2019: 4100,
      noise_change_2016_2019: 1.05,
      phone_email_change_2016_2019: -0.36,
      night_share_of_rise: 0.52,
    },
    relabel: { general_2023: 4000, general_2024: 4400, general_change: 0.1, construction_2023: 2000, construction_2024: 900, construction_change: -0.55, noise_change: -0.117 },
    hours: {
      window: [2018, 2023],
      phone_night_share: 0.008,
      online_night_share: 0.37,
      night_share_early: 0.002,
      night_share_late: 0.28,
      early_window: [2012, 2016],
      // A small count in findings.json. The server must not print it either.
      early_night_requests: 7,
      early_requests: 9000,
    },
    areas: {
      window: [2021, 2023],
      rows: [{ area: "Alder" }, { area: "Birch" }, { area: "Cedar" }],
      city_per_1000_residents: 3.4,
      top_raw: row("Alder", 150, 5, 1),
      top_rate: row("Birch", 19, 6.2, 3),
    },
    models: { window: [2018, 2023], areas: 3, explained_main: 0.757, within_permits: { irr: 1.0, low: 0.929, high: 1.076 } },
  };
}

export interface FixtureOptions {
  /** Write every dirty cell the way the pipeline would: no number, `suppressed: true`. */
  clean?: boolean;
  /** Change the manifest before it is written. */
  manifest?: (m: Record<string, unknown>) => void;
  /** Change the findings before they are written. */
  findings?: (f: Record<string, unknown>) => void;
  /** Tables to leave out of the directory and the manifest. */
  omit?: string[];
  /** Extra rows for area_year, in the same form, to test what the reader refuses. */
  extraAreaYear?: Spec[];
}

function parquet(columns: { name: string; type: "STRING" | "INT32" | "BOOLEAN" | "DOUBLE"; data: unknown[] }[]): Buffer {
  return Buffer.from(parquetWriteBuffer({ columnData: columns.map((column) => ({ ...column, nullable: true })) }));
}

/** Writes the dataset to `dir` and returns how many dirty cells went into the files. */
export function writeDataset(dir: string, options: FixtureOptions = {}): { dirty: number } {
  mkdirSync(dir, { recursive: true });
  const tables: { name: string; sha256: string; bytes: number }[] = [];
  const write = (name: string, bytes: Buffer): void => {
    writeFileSync(join(dir, `${name}.parquet`), bytes);
    tables.push({ name, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.byteLength });
  };
  let dirty = 0;
  for (const table of TABLES) {
    if (options.omit?.includes(table.name) === true) continue;
    const rows = table.name === "area_year" ? [...table.rows, ...(options.extraAreaYear ?? [])] : table.rows;
    const n: (number | null)[] = [];
    const suppressed: boolean[] = [];
    for (const spec of rows) {
      const count = spec.at(-1) as Count;
      if (typeof count === "number") {
        n.push(count);
        suppressed.push(false);
      } else if (count === "S" || options.clean === true) {
        n.push(null);
        suppressed.push(true);
      } else {
        dirty += 1;
        n.push(count.D);
        suppressed.push(false);
      }
    }
    write(
      table.name,
      parquet([
        ...table.columns.map(([name, type], i) => ({ name, type, data: rows.map((spec) => spec[i]) })),
        { name: "n", type: "INT32" as const, data: n },
        { name: "suppressed", type: "BOOLEAN" as const, data: suppressed },
      ]),
    );
  }
  const fact = <K extends keyof (typeof AREA_FACTS)[number]>(name: K, type: "STRING" | "INT32" | "DOUBLE") => ({ name, type, data: AREA_FACTS.map((row) => row[name]) });
  write(
    "area_facts",
    parquet([
      fact("area", "STRING"),
      fact("population", "INT32"),
      fact("dwellings_occupied", "INT32"),
      fact("renter_share", "DOUBLE"),
      fact("apartment_share", "DOUBLE"),
      fact("highrise_share", "DOUBLE"),
      fact("single_detached_share", "DOUBLE"),
    ]),
  );
  const m = { ...manifest(), tables };
  options.manifest?.(m);
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(m, null, 1));
  const f = findings();
  options.findings?.(f);
  writeFileSync(join(dir, "findings.json"), JSON.stringify(f, null, 1));
  return { dirty };
}
