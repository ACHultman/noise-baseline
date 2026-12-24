import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Dataset, type Manifest, type Tables } from "../src/data.js";
import { QueryError, areaProfile, close, countRequests, sum, type CountQuery, type Row } from "../src/query.js";
import { writeDataset } from "./fixtures/dataset.js";
import { scratch } from "./helpers.js";

const work = scratch();
let tables: Tables;
let manifest: Manifest;
beforeAll(async () => {
  writeDataset(work.dir);
  const data = new Dataset(work.dir);
  manifest = data.manifest;
  tables = await data.tables();
});
afterAll(() => {
  work.remove();
});

const count = (query: CountQuery) => countRequests(query, tables, manifest);
const brief = (rows: Row[]) => rows.filter((row) => row.n !== 0).map((row) => [row.label, row.n, row.cells_withheld]);

describe("adding up under the minimum cell rule", () => {
  it("keeps the published total and the withheld cells apart", () => {
    expect(sum([{ category: "noise", n: 40 }, { category: "noise", n: null }, { category: "noise", n: 12 }], 10)).toEqual({ n: 52, cells_withheld: 1 });
  });

  it("withholds a small count even if a cell reaches it unwithheld", () => {
    expect(sum([{ category: "noise", n: 7 }, { category: "noise", n: 40 }], 10)).toEqual({ n: 40, cells_withheld: 1 });
  });

  it("does not publish a total from 1 to 9, however it came about", () => {
    for (let n = 1; n <= 9; n += 1) expect(close(n, 0, 10)).toEqual({ n: null, cells_withheld: 1 });
    expect(close(10, 0, 10)).toEqual({ n: 10, cells_withheld: 0 });
  });

  it("calls a sum with nothing published withheld, and a sum of nothing zero", () => {
    expect(close(0, 3, 10)).toEqual({ n: null, cells_withheld: 3 });
    expect(sum([], 10)).toEqual({ n: 0, cells_withheld: 0 });
  });
});

describe("choosing a table", () => {
  it("answers a city-wide count by year from the table that withholds least", () => {
    const result = count({ category: "noise", by: "year", year_from: 2021, year_to: 2024 });
    // area_year could answer too, but five of its cells are withheld. type_year has none.
    expect(result.table).toBe("type_year");
    expect(brief(result.rows)).toEqual([["2021", 45, 0], ["2022", 66, 0], ["2023", 80, 0], ["2024", 30, 0]]);
    expect(result.total).toEqual({ n: 221, cells_withheld: 0 });
  });

  it("fills in the years with no rows as zero", () => {
    const result = count({ category: "noise", by: "year", year_from: 2019, year_to: 2021 });
    expect(result.rows.map((row) => [row.year, row.n])).toEqual([[2019, 0], [2020, 0], [2021, 45]]);
  });

  it("answers one area by year from area_year", () => {
    const result = count({ category: "noise", by: "year", area: "Birch", year_from: 2021, year_to: 2023 });
    expect(result.table).toBe("area_year");
    expect(result.rows.map((row) => [row.year, row.n, row.cells_withheld])).toEqual([[2021, null, 1], [2022, 12, 0], [2023, null, 1]]);
    expect(result.total).toEqual({ n: 12, cells_withheld: 2 });
  });

  it("answers one area by part of the day, summed over the years", () => {
    const result = count({ category: "noise", by: "daypart", area: "Alder", year_from: 2022, year_to: 2023 });
    expect(result.table).toBe("area_year_daypart");
    expect(result.rows.map((row) => [row.daypart, row.n])).toEqual([["night", 45], ["morning", 40], ["afternoon", 15], ["evening", 10]]);
    expect(result.total).toEqual({ n: 110, cells_withheld: 0 });
  });

  it("gives a row per year and value when asked", () => {
    const result = count({ category: "noise", by: "daypart", area: "Alder", year_from: 2022, year_to: 2023, per_year: true });
    expect(result.dims).toEqual(["year", "daypart"]);
    expect(result.rows).toHaveLength(8);
    expect(result.rows[0]).toMatchObject({ year: 2022, daypart: "night", n: 25, label: "2022, Night, 22:00 to 06:59" });
    expect(result.rows[3]).toMatchObject({ year: 2022, daypart: "evening", n: 0, cells_withheld: 0 });
  });

  it("lists areas alphabetically with Unknown last, not by count", () => {
    const result = count({ category: "noise", by: "area", year_from: 2023, year_to: 2023 });
    expect(result.rows.map((row) => [row.area, row.n, row.cells_withheld])).toEqual([["Alder", 60, 0], ["Birch", null, 1], ["Cedar", null, 1], ["Unknown", 11, 0]]);
    expect(result.total).toEqual({ n: 71, cells_withheld: 2 });
  });

  it("answers months, channels, hours and days of the week city-wide", () => {
    expect(brief(count({ category: "noise", by: "month", year_from: 2023, year_to: 2023 }).rows)).toEqual([["January", 70, 0], ["February", null, 1], ["March", null, 1]]);
    const channels = count({ category: "noise", by: "channel", year_from: 2023, year_to: 2023 });
    // Three tables can answer. city_year_channel withholds nothing, city_year_hour one cell, city_month_channel two.
    expect(channels.table).toBe("city_year_channel");
    expect(brief(channels.rows)).toEqual([["Phone", 30, 0], ["Web", 46, 0]]);
    expect(brief(count({ category: "noise", by: "hour", channel: "Web" }).rows)).toEqual([["02:00", null, 1], ["23:00", 40, 0]]);
    expect(brief(count({ category: "noise", by: "day_of_week", year_from: 2023, year_to: 2023 }).rows)).toEqual([["Monday", 20, 0], ["Saturday", 58, 0], ["Sunday", null, 1]]);
  });

  it("does without the two coarser city tables when a data directory has none", async () => {
    const older = scratch();
    try {
      writeDataset(older.dir, { omit: ["city_year_channel", "city_year_month"] });
      const data = new Dataset(older.dir);
      const loaded = await data.tables();
      expect(loaded.requests.city_year_channel).toBeUndefined();
      const channels = countRequests({ category: "noise", by: "channel", year_from: 2023, year_to: 2023 }, loaded, data.manifest);
      expect(channels.table).toBe("city_year_hour");
      expect(brief(channels.rows)).toEqual([["Phone", 30, 0], ["Web", 40, 1]]);
      expect(countRequests({ category: "noise", by: "month" }, loaded, data.manifest).table).toBe("city_month_channel");
    } finally {
      older.remove();
    }
  });

  it("refuses to answer when a table it cannot do without is missing", async () => {
    const broken = scratch();
    try {
      writeDataset(broken.dir, { omit: ["area_year"] });
      await expect(new Dataset(broken.dir).tables()).rejects.toThrow(/manifest\.json does not list area_year\.parquet|Cannot read area_year\.parquet/);
    } finally {
      broken.remove();
    }
  });

  it("gives hours for one area pooled by era, and only that way", () => {
    const result = count({ category: "noise", by: "hour", area: "Alder" });
    expect(result).toMatchObject({ table: "area_era_hour", years: null, dims: ["era", "hour"] });
    expect(result.rows).toHaveLength(48);
    expect(brief(result.rows)).toEqual([
      ["2010 to 2017: phone and e-mail, 09:00", 21, 0],
      ["2018 on: web form and app available, 03:00", null, 1],
      ["2018 on: web form and app available, 09:00", 14, 0],
      ["2018 on: web form and app available, 23:00", 33, 0],
    ]);
  });

  it("refuses what no table supports, and says what is supported", () => {
    const refuse = (query: CountQuery) => {
      try {
        count(query);
      } catch (error) {
        expect(error).toBeInstanceOf(QueryError);
        return (error as Error).message;
      }
      throw new Error("was not refused");
    };
    expect(refuse({ category: "noise", by: "hour", area: "Alder", year_from: 2023 })).toMatch(/only pooled over two eras \(2010-2017 and 2018-now\), not by year/);
    expect(refuse({ category: "noise", by: "hour", area: "Alder", per_year: true })).toMatch(/Drop year_from, year_to and per_year/);
    for (const by of ["month", "channel", "day_of_week"] as const) {
      expect(refuse({ category: "noise", by, area: "Alder" })).toMatch(/city-wide only, not by area.*For one area: by year or daypart/);
    }
    expect(refuse({ category: "noise", by: "year", area: "Alder", channel: "Web" })).toMatch(/city-wide only/);
    expect(refuse({ category: "noise", by: "area", area: "Alder" })).toMatch(/lists every area/);
    expect(refuse({ category: "noise", by: "daypart", channel: "Web" })).toMatch(/No published table has daypart, channel together.*The channel filter/);
    expect(refuse({ category: "noise", by: "year", year_from: 2023, year_to: 2021 })).toMatch(/year_from \(2023\) is after year_to \(2021\)/);
  });
});

describe("one area against the city", () => {
  it("computes the two rates for the default window, the three most recent complete years", () => {
    const profile = areaProfile("Alder", undefined, undefined, tables, manifest);
    expect(profile.years).toEqual({ from: 2021, to: 2023, count: 3 });
    expect(profile.rates).toEqual({
      noise_requests: { n: 150, cells_withheld: 0 },
      other_requests: { n: 3000, cells_withheld: 0 },
      population: 10000,
      noise_per_1000_residents_per_year: 5,
      noise_per_1000_other_requests: 50,
      other_requests_per_1000_residents_per_year: 100,
    });
    expect(profile.census).toEqual({ renter_share: 0.5, apartment_share: 0.4, highrise_share: 0.2, single_detached_share: 0.3 });
  });

  it("gives no rate when part of the count is withheld", () => {
    // The city's noise count has five withheld cells in it. Its other-request count has none.
    const { city } = areaProfile("Alder", undefined, undefined, tables, manifest);
    expect(city.noise_requests).toEqual({ n: 162, cells_withheld: 5 });
    expect(city.noise_per_1000_residents_per_year).toBeNull();
    expect(city.noise_per_1000_other_requests).toBeNull();
    expect(city).toMatchObject({ population: 17000, other_requests: { n: 5100, cells_withheld: 0 }, other_requests_per_1000_residents_per_year: 100 });
    expect(city.noise_requests_without_area).toEqual({ n: 11, cells_withheld: 0 });

    const birch = areaProfile("Birch", undefined, undefined, tables, manifest).rates;
    expect(birch.noise_requests).toEqual({ n: 12, cells_withheld: 2 });
    expect(birch.noise_per_1000_residents_per_year).toBeNull();
    const cedar = areaProfile("Cedar", undefined, undefined, tables, manifest).rates;
    expect(cedar.noise_requests).toEqual({ n: null, cells_withheld: 3 });
    expect(cedar.noise_per_1000_other_requests).toBeNull();
  });

  it("takes a range of years, or one end of one", () => {
    expect(areaProfile("Alder", 2023, 2024, tables, manifest).rates.noise_requests.n).toBe(90);
    expect(areaProfile("Alder", 2024, undefined, tables, manifest).years).toEqual({ from: 2024, to: 2024, count: 1 });
    expect(areaProfile("Alder", undefined, 2021, tables, manifest).years).toEqual({ from: 2021, to: 2021, count: 1 });
    expect(() => areaProfile("Alder", 2023, 2021, tables, manifest)).toThrow(QueryError);
    expect(() => areaProfile("Unknown", undefined, undefined, tables, manifest)).toThrow(/no census figures/);
  });
});
