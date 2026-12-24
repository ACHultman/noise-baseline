import type { Client } from "@modelcontextprotocol/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { SHIPPED_DATA_DIR } from "../src/data.js";
import { MAX_ROWS, SERVER_VERSION } from "../src/server.js";
import { ATTRIBUTION, writeDataset } from "./fixtures/dataset.js";
import { ERAS, call, connect, scratch, textOf, type ToolResult } from "./helpers.js";

/** Every question the fixture can answer, and a few it withholds most of. */
const QUESTIONS: [string, Record<string, unknown>][] = [
  ["describe_data", {}],
  ["findings", {}],
  ...["Alder", "Birch", "Cedar"].flatMap((area): [string, Record<string, unknown>][] => [
    ["area_profile", { area }],
    ["area_profile", { area, year_from: 2021, year_to: 2024 }],
    ["area_profile", { area, year_from: 2023, year_to: 2023 }],
    ["count_requests", { category: "noise", by: "year", area }],
    ["count_requests", { category: "noise", by: "daypart", area }],
    ["count_requests", { category: "noise", by: "daypart", area, year_from: 2023, per_year: true }],
    ["count_requests", { category: "noise", by: "hour", area }],
  ]),
  ...(["year", "area", "daypart", "month", "channel", "hour", "day_of_week"] as const).flatMap((by): [string, Record<string, unknown>][] => [
    ["count_requests", { category: "noise", by }],
    ["count_requests", { category: "noise", by, year_from: 2023, year_to: 2023 }],
    ["count_requests", { category: "noise", by, year_from: 2021, per_year: true }],
    ["count_requests", { category: "animal", by }],
    ["count_requests", { category: "other", by, year_from: 2022 }],
  ]),
  ["count_requests", { category: "noise", by: "month", channel: "Web" }],
  ["count_requests", { category: "noise", by: "hour", channel: "Web", year_from: 2023, per_year: true }],
  ["count_requests", { category: "noise", by: "year", area: "Unknown" }],
];

/** Every number in a result that is a count of requests: any value under a key named `n`. */
function counts(value: unknown, found: number[] = []): number[] {
  if (Array.isArray(value)) for (const item of value) counts(item, found);
  else if (value !== null && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      if (name === "n" && typeof inner === "number") found.push(inner);
      else counts(inner, found);
    }
  }
  return found;
}

/** Every count printed in the text of a result: the number after the last colon on a line. Rates are not counts. */
function printed(text: string): number[] {
  return text
    .split("\n")
    .filter((line) => !line.includes("per 1,000"))
    .map((line) => /: ([\d,]+)(?: \(\+\d+ withheld cells?\)| published, .*)?$/.exec(line)?.[1])
    .filter((match): match is string => match !== undefined)
    .map((match) => Number(match.replaceAll(",", "")));
}

describe.each(ERAS)("the server over $era, on the fixture", ({ mode, negotiated }) => {
  const work = scratch();
  let client: Client;
  let close: () => Promise<void>;
  beforeAll(() => {
    writeDataset(work.dir);
  });
  afterAll(() => {
    work.remove();
  });
  beforeEach(async () => {
    ({ client, close } = await connect(work.dir, mode));
  });
  afterEach(async () => {
    await close();
  });

  it("negotiates the era it was asked for and says who it is", () => {
    expect(client.getNegotiatedProtocolVersion()).toBe(negotiated);
    expect(client.getServerVersion()).toMatchObject({ name: "noise-baseline", version: SERVER_VERSION });
    expect(client.getInstructions()).toMatch(/describe_data first/);
    expect(client.getInstructions()).toMatch(/complaints, not sound measurements/);
    // No resources and no prompts: nothing is declared that is not served.
    expect(client.getServerCapabilities()).toMatchObject({ tools: {} });
    expect(client.getServerCapabilities()?.resources).toBeUndefined();
    expect(client.getServerCapabilities()?.prompts).toBeUndefined();
  });

  it("lists four tools, all read-only and closed-world, with schemas on both sides", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["describe_data", "count_requests", "area_profile", "findings"]);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.description).toMatch(/Use it (when|before)/);
      expect(tool.description).toMatch(/Do not|does not/);
      expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      expect(tool.outputSchema?.type).toBe("object");
      expect(tool.annotations).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    }
  });

  it("builds the enums and the year bounds from the manifest, and describes every parameter", async () => {
    const { tools } = await client.listTools();
    const props = (name: string) => tools.find((tool) => tool.name === name)?.inputSchema.properties as Record<string, Record<string, unknown>>;
    const count = props("count_requests");
    expect(count.category?.enum).toEqual(["noise", "other", "animal"]);
    expect(count.area?.enum).toEqual(["Alder", "Birch", "Cedar", "Unknown"]);
    expect(count.channel?.enum).toEqual(["Phone", "Web"]);
    expect(count.by?.enum).toEqual(["year", "area", "daypart", "month", "channel", "hour", "day_of_week"]);
    expect(count.year_from).toMatchObject({ type: "integer", minimum: 2012, maximum: 2024 });
    expect(count.year_to).toMatchObject({ type: "integer", minimum: 2012, maximum: 2024 });
    // A profile is of a place with residents. "Unknown" is not one.
    expect(props("area_profile").area?.enum).toEqual(["Alder", "Birch", "Cedar"]);
    expect(props("area_profile").year_to).toMatchObject({ minimum: 2012, maximum: 2024 });
    for (const tool of tools) {
      for (const [name, schema] of Object.entries(props(tool.name))) expect(schema.description, `${tool.name}.${name} has no description`).toBeTruthy();
    }
  });

  it("never lets a count from 1 to 9 out, though the files are full of them", async () => {
    let seen = 0;
    for (const [name, args] of QUESTIONS) {
      const result = await call(client, name, args);
      expect(result.isError, `${name} ${JSON.stringify(args)}: ${textOf(result)}`).not.toBe(true);
      for (const n of [...counts(result.structuredContent), ...printed(textOf(result))]) {
        seen += 1;
        expect(n === 0 || n >= 10, `${name} ${JSON.stringify(args)} published the count ${n}`).toBe(true);
      }
    }
    // The walk found the counts it was meant to check.
    expect(seen).toBeGreaterThan(500);
  });

  it("answers the dirty fixture exactly as it answers the same data with those cells withheld by the pipeline", async () => {
    const tidy = scratch();
    const other = await (async () => {
      expect(writeDataset(tidy.dir, { clean: true }).dirty).toBe(0);
      return connect(tidy.dir, mode);
    })();
    try {
      for (const [name, args] of QUESTIONS) {
        const [dirty, clean] = [await call(client, name, args), await call(other.client, name, args)];
        expect(dirty.structuredContent, `${name} ${JSON.stringify(args)}`).toEqual(clean.structuredContent);
        expect(textOf(dirty)).toBe(textOf(clean));
      }
    } finally {
      await other.close();
      tidy.remove();
    }
  });

  it("gives no rate that a withheld count could be worked back from", async () => {
    const birch = (await call(client, "area_profile", { area: "Birch" })).structuredContent as { rates: Record<string, unknown>; city: Record<string, unknown> };
    expect(birch.rates).toMatchObject({ noise_requests: { n: 12, cells_withheld: 2 }, noise_per_1000_residents_per_year: null, noise_per_1000_other_requests: null });
    expect(birch.city).toMatchObject({ noise_per_1000_residents_per_year: null, noise_per_1000_other_requests: null });
    const cedar = await call(client, "area_profile", { area: "Cedar" });
    expect(cedar.structuredContent).toMatchObject({ rates: { noise_requests: { n: null, cells_withheld: 3 } } });
    expect(textOf(cedar)).toContain("Noise requests: withheld published, plus 3 withheld cells of 1 to 9 each");
    expect(textOf(cedar)).toContain("Noise requests per 1,000 residents a year: not published");
  });

  it("answers the question in the brief: one area by part of the day over three years", async () => {
    const result = await call(client, "count_requests", { category: "noise", area: "Alder", by: "daypart", year_from: 2022, year_to: 2024 });
    expect(result.structuredContent).toMatchObject({
      category: { key: "noise", label: "Noise on private property" },
      area: "Alder",
      channel: null,
      by: "daypart",
      years: { from: 2022, to: 2024 },
      table: "area_year_daypart",
      total_rows: 4,
      truncated: false,
      total: { n: 140, cells_withheld: 0 },
      withheld: null,
      incomplete_years: [2024],
    });
    expect(textOf(result)).toBe(
      [
        "Noise on private property, Alder, 2022 to 2024, by daypart. From the table area_year_daypart.",
        "  Night, 22:00 to 06:59: 45",
        "  Morning, 07:00 to 11:59: 70",
        "  Afternoon, 12:00 to 16:59: 15",
        "  Evening, 17:00 to 21:59: 10",
        "Total: 140",
        "2024 is not a complete year: the data stops at 2024-06-30.",
        "About the category: Both noise types together.",
        "",
        "Complaints, not sound measurements. Hours are when a request was filed. Local area is the finest geography. Data through 2024-06-30.",
        `Not a City of Vancouver publication. ${ATTRIBUTION.join(" ")}`,
      ].join("\n"),
    );
  });

  it("says how to read a sum that has withheld cells in it", async () => {
    const result = await call(client, "count_requests", { category: "noise", by: "area", year_from: 2023, year_to: 2023 });
    expect(result.structuredContent).toMatchObject({
      total: { n: 71, cells_withheld: 2 },
      withheld: "2 cells were withheld because the count was from 1 to 9. Each n is the sum of the published cells only. The true count is higher by 1 to 9 for each withheld cell.",
    });
    expect(textOf(result)).toContain("  Birch: withheld (+1 withheld cell)\n  Cedar: withheld (+1 withheld cell)\n  Unknown (no area published): 11\nTotal: 71\n2 cells were withheld");
  });

  it("carries the standing notes and the attribution, verbatim, on every result", async () => {
    for (const [name, args] of [QUESTIONS[0], QUESTIONS[1], ["area_profile", { area: "Alder" }], ["count_requests", { category: "noise", by: "year" }]] as [string, Record<string, unknown>][]) {
      const result = await call(client, name, args);
      const notes = (result.structuredContent as { notes: Record<string, unknown> }).notes;
      expect(notes.attribution, name).toEqual(ATTRIBUTION);
      expect(notes.data_through).toBe("2024-06-30");
      expect(notes.what).toMatch(/not a sound measurement/);
      expect(notes.hours).toMatch(/when the request was filed, not when the noise happened/);
      expect(notes.geography).toMatch(/no addresses, coordinates, businesses or complainants/);
      const text = textOf(result);
      for (const line of ATTRIBUTION) expect(text, name).toContain(line);
      expect(text).toContain("Complaints, not sound measurements. Hours are when a request was filed.");
      expect(text).toContain("Data through 2024-06-30.");
      expect(text).toContain("Not a City of Vancouver publication.");
    }
  });

  it("describes the data without a single count", async () => {
    const result = await call(client, "describe_data");
    expect(result.structuredContent).toMatchObject({
      areas: ["Alder", "Birch", "Cedar"],
      years: { first: 2012, last: 2024, last_complete: 2023 },
      channels: ["Phone", "Web"],
      minimum_cell: { size: 10 },
    });
    const out = result.structuredContent as { categories: { key: string; note: string }[]; caveats: string[]; minimum_cell: { rule: string } };
    expect(out.categories.map((c) => c.key)).toEqual(["noise", "other", "animal"]);
    expect(out.categories[2]?.note).toBe("Includes barking, and also bites.");
    expect(out.minimum_cell.rule).toMatch(/A count from 1 to 9 is never published/);
    expect(out.caveats.join(" ")).toMatch(/cannot be attributed to an address, a building or a business/);
    expect(counts(result.structuredContent)).toEqual([]);
  });

  it("states the findings from the file, each with its caveat, and gates the counts in them too", async () => {
    const result = await call(client, "findings");
    const out = result.structuredContent as { findings: { id: string; statement: string; caveat: string }[] };
    expect(out.findings.map((f) => f.id)).toEqual(["new_channel", "filing_hour", "two_types", "denominators", "two_covariates", "permits"]);
    for (const finding of out.findings) expect(finding.caveat.length).toBeGreaterThan(40);
    const by = Object.fromEntries(out.findings.map((f) => [f.id, f.statement]));
    expect(by.new_channel).toBe(
      "Noise requests rose 105% between 2016 and 2019: 2,000 to 4,100. Over the same years requests by phone and e-mail fell 36%. The rise arrived by web form and app, which first took noise reports in July 2017, and 52% of it was filed between 22:00 and 07:00, when the phone line takes almost nothing.",
    );
    // The fixture's findings say 7 of 9,000. Seven is not printed.
    expect(by.filing_hour).toContain("From 2012 to 2016, before online reporting, fewer than 10 of 9,000 noise requests were opened at night (0.2%).");
    expect(by.filing_hour).toContain("0.8% of noise requests by phone");
    expect(by.two_types).toContain("fell 55% (2,000 to 900)");
    expect(by.two_types).toContain("The two types together fell 12%.");
    expect(by.denominators).toBe(
      "From 2021 to 2023, Alder has the most noise requests (150). Birch has the most per resident (6.2 per 1,000 residents a year, against 3.4 for the city), and is 3rd of 3 when its noise requests are set against everything else reported there.",
    );
    expect(by.two_covariates).toContain("account for 76% of the spread");
    expect(by.permits).toContain("rate ratio 1.00 per doubling, 95% interval 0.93 to 1.08");
  });

  it("keeps a neutral tone: no superlatives about sound anywhere it speaks", async () => {
    const { tools } = await client.listTools();
    const said = [client.getInstructions() ?? "", ...tools.map((tool) => `${tool.description ?? ""} ${JSON.stringify(tool.inputSchema)} ${JSON.stringify(tool.outputSchema)}`)];
    for (const [name, args] of QUESTIONS) said.push(textOf(await call(client, name, args)));
    for (const text of said) expect(text).not.toMatch(/noisiest|loudest|quietest|worst|hot ?spot|\brank(ed|s)? (first|highest|top)/i);
    // And nothing with a rank in it comes back as data.
    for (const [name, args] of QUESTIONS) expect(JSON.stringify((await call(client, name, args)).structuredContent)).not.toMatch(/"rank/);
  });

  it("caps the rows and says so", async () => {
    const result = await call(client, "count_requests", { category: "noise", by: "hour", per_year: true });
    const out = result.structuredContent as { rows: unknown[]; total_rows: number; truncated: boolean; total: { n: number } };
    expect(out.total_rows).toBe(13 * 24);
    expect(out.rows).toHaveLength(MAX_ROWS);
    expect(out.truncated).toBe(true);
    // The total is of every row, including the ones the cap dropped.
    expect(out.total.n).toBe(70);
    expect(textOf(result)).toContain(`112 more rows are not shown: the limit is ${MAX_ROWS}. Narrow the years.`);
  });

  it("refuses a combination no table supports as a tool error that says what to do", async () => {
    const hours = await call(client, "count_requests", { category: "noise", by: "hour", area: "Alder", year_from: 2023 });
    expect(hours.isError).toBe(true);
    expect(textOf(hours)).toMatch(/Hours by area are published only pooled over two eras.*Drop year_from, year_to and per_year/);
    const months = await call(client, "count_requests", { category: "noise", by: "month", area: "Alder" });
    expect(months.isError).toBe(true);
    expect(textOf(months)).toMatch(/Months, channels and days of the week are published city-wide only/);
    const backwards = await call(client, "area_profile", { area: "Alder", year_from: 2024, year_to: 2022 });
    expect(backwards.isError).toBe(true);
    expect(textOf(backwards)).toMatch(/year_from \(2024\) is after year_to \(2022\)/);
  });

  it("refuses arguments the schema does not allow, naming what was wrong", async () => {
    const bad: [string, Record<string, unknown>, RegExp][] = [
      ["count_requests", { category: "noise", by: "year", areas: "Alder" }, /areas/],
      ["count_requests", { category: "loudness", by: "year" }, /category/],
      ["count_requests", { category: "noise", by: "address" }, /by/],
      ["count_requests", { category: "noise", by: "year", area: "123 Main St" }, /area/],
      ["count_requests", { category: "noise", by: "year", year_from: 1999 }, /year_from/],
      ["count_requests", { category: "noise", by: "year", year_to: 2023.5 }, /year_to/],
      ["count_requests", { category: "noise" }, /by/],
      ["area_profile", { area: "Unknown" }, /area/],
      ["area_profile", {}, /area/],
      ["describe_data", { verbose: true }, /verbose/],
      ["findings", { topic: "areas" }, /topic/],
    ];
    for (const [name, args, pattern] of bad) {
      const result = await call(client, name, args);
      expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
      expect(textOf(result)).toMatch(pattern);
    }
  });

  it("answers an unknown tool with a protocol error, not a result", async () => {
    await expect(client.callTool({ name: "rank_areas", arguments: {} })).rejects.toMatchObject({ code: -32602 });
  });
});

describe("the server when the data files are wrong", () => {
  it("turns a checksum mismatch into a tool error, and still describes itself", async () => {
    const work = scratch();
    writeDataset(work.dir, { manifest: (m) => { m.tables = (m.tables as { name: string }[]).map((table) => (table.name === "area_year" ? { ...table, sha256: "0".repeat(64) } : table)); } });
    const { client, close } = await connect(work.dir);
    try {
      const result: ToolResult = await call(client, "count_requests", { category: "noise", by: "year" });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/area_year\.parquet does not match its checksum/);
      expect((await call(client, "describe_data")).isError).not.toBe(true);
    } finally {
      await close();
      work.remove();
    }
  });
});

/**
 * The files in site/data/ are regenerated, so nothing here depends on a
 * count. What is checked is shape, the rule, and that the server's own
 * arithmetic agrees with the pipeline's for the one window both compute.
 */
describe("the server on the data shipped in site/data/", () => {
  let client: Client;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ client, close } = await connect(SHIPPED_DATA_DIR));
  });
  afterAll(async () => {
    await close();
  });

  it("has 22 areas, a noise category, and the two attribution lines", async () => {
    const out = (await call(client, "describe_data")).structuredContent as { areas: string[]; categories: { key: string }[]; notes: { attribution: string[] } };
    expect(out.areas).toHaveLength(22);
    expect(out.areas).toEqual([...out.areas].sort((a, b) => a.localeCompare(b, "en")));
    expect(out.areas).not.toContain("Unknown");
    expect(out.categories.map((c) => c.key)).toContain("noise");
    expect(out.notes.attribution[0]).toBe("Contains information licensed under the Open Government Licence – Vancouver.");
    expect(out.notes.attribution[1]).toMatch(/^Adapted from Statistics Canada, .*This does not constitute an endorsement by Statistics Canada of this product\.$/);
  });

  it("answers every breakdown for every category without publishing a count from 1 to 9", async () => {
    const { categories, areas } = (await call(client, "describe_data")).structuredContent as { categories: { key: string }[]; areas: string[] };
    let seen = 0;
    const check = async (name: string, args: Record<string, unknown>) => {
      const result = await call(client, name, args);
      expect(result.isError, `${name} ${JSON.stringify(args)}: ${textOf(result)}`).not.toBe(true);
      for (const n of [...counts(result.structuredContent), ...printed(textOf(result))]) {
        seen += 1;
        expect(n === 0 || n >= 10, `${name} ${JSON.stringify(args)} published the count ${n}`).toBe(true);
      }
    };
    for (const { key } of categories) {
      for (const by of ["year", "area", "daypart", "month", "channel", "hour", "day_of_week"]) await check("count_requests", { category: key, by });
      for (const area of [areas[0], areas[9], "Unknown"]) {
        for (const by of ["year", "daypart", "hour"]) await check("count_requests", { category: key, by, area });
      }
    }
    for (const area of areas) await check("area_profile", { area, year_from: 2009 });
    await check("findings", {});
    expect(seen).toBeGreaterThan(2000);
  });

  it("answers noise in Kitsilano by part of the day for the last three years", async () => {
    const { years } = (await call(client, "describe_data")).structuredContent as { years: { last: number } };
    const result = await call(client, "count_requests", { category: "noise", area: "Kitsilano", by: "daypart", year_from: years.last - 2, year_to: years.last });
    const out = result.structuredContent as { table: string; rows: { daypart: string; n: number | null }[]; total: { n: number } };
    expect(out.table).toBe("area_year_daypart");
    expect(out.rows.map((row) => row.daypart)).toEqual(["night", "morning", "afternoon", "evening"]);
    expect(out.total.n).toBeGreaterThan(100);
  });

  it("counts the same noise requests a year as the pipeline's findings do, whichever table it picks", async () => {
    const findings = JSON.parse((await import("node:fs")).readFileSync(`${SHIPPED_DATA_DIR}findings.json`, "utf8")) as { yearly: { year: number; noise: number }[] };
    const out = (await call(client, "count_requests", { category: "noise", by: "year" })).structuredContent as { rows: { year: number; n: number | null; cells_withheld: number }[] };
    const whole = out.rows.filter((row) => row.cells_withheld === 0);
    expect(whole.length).toBeGreaterThan(10);
    for (const row of whole) {
      const expected = findings.yearly.find((y) => y.year === row.year);
      if (expected) expect(row.n, String(row.year)).toBe(expected.noise);
    }
  });

  it("computes the same rates for an area as the pipeline's findings do", async () => {
    const findings = JSON.parse((await import("node:fs")).readFileSync(`${SHIPPED_DATA_DIR}findings.json`, "utf8")) as {
      areas: { window: [number, number]; city_per_1000_residents: number; city_per_1000_other: number; rows: { area: string; noise: number; population: number; per_1000_residents: number; per_1000_other: number }[] };
    };
    const [year_from, year_to] = findings.areas.window;
    for (const expected of findings.areas.rows.filter((_, i) => i % 5 === 0)) {
      const out = (await call(client, "area_profile", { area: expected.area, year_from, year_to })).structuredContent as { rates: Record<string, number> & { noise_requests: { n: number } }; city: Record<string, number> };
      expect(out.rates.noise_requests.n).toBe(expected.noise);
      expect(out.rates.population).toBe(expected.population);
      expect(out.rates.noise_per_1000_residents_per_year).toBeCloseTo(expected.per_1000_residents, 1);
      expect(out.rates.noise_per_1000_other_requests).toBeCloseTo(expected.per_1000_other, 0);
      expect(out.city.noise_per_1000_residents_per_year).toBeCloseTo(findings.areas.city_per_1000_residents, 1);
      expect(out.city.noise_per_1000_other_requests).toBeCloseTo(findings.areas.city_per_1000_other, 0);
    }
  });
});
