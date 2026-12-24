# The MCP server

The published tables, for an assistant. It answers questions like "noise complaints in Kitsilano by part of day, last three years" from the Parquet files in `site/data/`, which ship inside the package. It makes no network requests and writes nothing.

It is the same data as the explorer and the same rules. It counts complaints. It does not measure sound.

## Install

```sh
npx -y --allow-git=root github:ACHultman/noise-baseline#v0.1.0
```

In Claude Code:

```sh
claude mcp add noise-baseline -- npx -y --allow-git=root github:ACHultman/noise-baseline#v0.1.0
```

In a client that takes JSON:

```json
{
  "mcpServers": {
    "noise-baseline": {
      "command": "npx",
      "args": ["-y", "--allow-git=root", "github:ACHultman/noise-baseline#v0.1.0"]
    }
  }
}
```

Node 22 or later. `--allow-git=root` is what npm 12 needs to install from git. npm 10 and 11 ignore it. It is not on npm. The first run clones the repository, installs its dependencies and compiles the server, which takes a while. After that npm has it cached.

The tag pins the data as well as the code. `v0.1.0` answers from the files as they were at that tag. The site is refreshed more often than the server is tagged, so check `data_through` in any result.

## Tools

Four, all read-only.

| Tool | What it does |
| --- | --- |
| `describe_data` | The categories and what each includes, the 22 local areas, the years, the parts of the day, the minimum cell rule, the standing caveats. No counts. |
| `count_requests` | A count for one category, broken down one way: `year`, `area`, `daypart`, `month`, `channel`, `hour` or `day_of_week`. Optionally one area, one channel, a range of years, and `per_year` for a row per year. |
| `area_profile` | One area over a range of years: noise requests, per 1,000 residents a year, per 1,000 other requests, the city's figures beside them, 2021 population and housing shares. |
| `findings` | The six headline findings of the [report](../REPORT.md), each with its caveat. The numbers are read from `findings.json`. |

Every result carries the same notes: these are complaints and not measurements, an hour is the hour of filing, local area is the finest geography, the date the data runs to, and both attribution statements word for word.

### An example

The call:

```json
{ "name": "count_requests", "arguments": { "category": "noise", "area": "Kitsilano", "by": "daypart", "year_from": 2024, "year_to": 2026 } }
```

The text that came back, from the data through 2026-12-23:

```
Noise on private property, Kitsilano, 2024 to 2026, by daypart. From the table area_year_daypart.
  Night, 22:00 to 06:59: 396
  Morning, 07:00 to 11:59: 440
  Afternoon, 12:00 to 16:59: 352
  Evening, 17:00 to 21:59: 324
Total: 1,512
2026 is not a complete year: the data stops at 2026-12-23.
About the category: Both noise types together: the general one (music, parties, machinery, voices) and the construction one. The city split construction noise out in October 2016 and most online reports went back to the general type in May 2024, so only the sum is comparable over time. Neither type says what the sound was.

Complaints, not sound measurements. Hours are when a request was filed. Local area is the finest geography. Data through 2026-12-23.
Not a City of Vancouver publication. Contains information licensed under the Open Government Licence – Vancouver. Adapted from Statistics Canada, Census Profile, 2021 Census of Population, and 2021 Census cartographic boundary files. This does not constitute an endorsement by Statistics Canada of this product.
```

The same result as structured content has one object per row, `{"label": "Night, 22:00 to 06:59", "daypart": "night", "n": 396, "cells_withheld": 0}`, a `total`, the table it came from, and the notes as fields.

To run a call yourself from a clone, after `npm install`:

```sh
node mcp/scripts/call.mjs count_requests '{"category":"noise","area":"Kitsilano","by":"daypart","year_from":2024,"year_to":2026}'
```

## Which table answers

Each published table has some dimensions and not others. A question can be answered by a table that has every dimension it groups or filters by. When more than one can, the answer comes from the one that loses the fewest cells to the minimum cell rule. The result names the table.

| Question | Tables that can answer |
| --- | --- |
| City, by year | `area_year`, `type_year`, and every other table that has a year |
| City, by area | `area_year`, `area_year_daypart` |
| City, by part of the day | `city_year_dow`, `area_year_daypart` |
| City, by month | `city_year_month`, `city_month_channel` |
| City, by channel | `city_year_channel`, `city_month_channel`, `city_year_hour` |
| City, by hour | `city_year_hour` |
| City, by day of the week | `city_year_dow` |
| One area, by year | `area_year`, `area_year_daypart` |
| One area, by part of the day | `area_year_daypart` |
| One area, by hour | `area_era_hour`, pooled over two eras, no year range |

What is refused, with a message that says what would work:

- Months, channels and days of the week for one area. They are published city-wide only.
- Hours for one area in a range of years. Hours by area exist only pooled over 2010 to 2017 and 2018 on.
- The channel filter with anything but `year`, `month`, `hour` or `channel`.

## The minimum cell rule

A count from 1 to 9 is never returned. The files already withhold those cells. The server does not rely on that: it applies the rule to every cell as it reads it and to every sum before it returns it. A test feeds it files with small counts left in and checks that none comes out, and that the answers are identical to the ones from properly withheld files.

A sum that includes withheld cells is the sum of the published cells, with the number of withheld cells beside it as `cells_withheld`. The true count is higher by 1 to 9 for each. If nothing in a sum was published, `n` is null. A rate built on a count with a withheld cell in it is null too. Zero is a real zero.

The rule is about what a result shows. It is not a proof that no small number can be worked out by subtracting one result from another. [privacy.md](privacy.md) says the same of the files.

## Limits

- At most 200 rows in one result. A result with more says so and gives the count it dropped. The total still covers every row.
- Years are bounded by the data: 2009 to the year of `data_through`. Categories, areas and channels are fixed lists taken from the manifest. An argument the schema does not know is refused.
- `area_profile` is for the noise category only.
- The current year is partial. Results that include it say so.

## What it will not do

- **Find an address, a building or a business.** Local area is the finest geography in the data. The pipeline never downloads the address or coordinate fields.
- **Rank areas.** Lists of areas are alphabetical. `area_profile` returns one area and no rank. The one finding that names areas names them to show that the order changes with the denominator.
- **Say how loud anything is.** A request records that someone complained.
- **Say when noise happened.** The hour is when the request was filed. Before online reporting almost nothing was filed at night, because the phone line was closed.
- **Fetch anything.** No HTTP, no subprocess, no file written. A test reads the source and fails if an import that could do those things appears.
- **Follow text in the data.** Names from the manifest are checked against a narrow pattern before they are used. Labels and notes are passed on as data.

## Another copy of the data

`NOISE_BASELINE_DATA_DIR` points the server at a different directory with the same files. It has to be an absolute path, or start with `~/`. The server checks each Parquet file against the SHA-256 in that directory's `manifest.json` and refuses a file that does not match. That catches a half-written directory. It is not a defence against someone who can write to the directory, since they can rewrite the manifest too.

## Development

From the repository root:

```sh
npm install          # also builds, into mcp/dist/
npm run mcp:check    # lint, typecheck, tests, then pack the tarball and run what was installed
npm run mcp:pedant   # the mcp-pedant review. It should have nothing to say.
```

The source is `mcp/src/`: `data.ts` reads and checks the files, `query.ts` chooses a table and adds up, `findings.ts` turns `findings.json` into sentences, `server.ts` is the four tools, `index.ts` is the command. It started from [careful-mcp-server](https://github.com/ACHultman/careful-mcp-server).

The tests are in `mcp/test/` at three levels: plain functions, the server and a client in one process in both protocol eras, and the compiled binary over real pipes. Exact numbers are asserted against a small invented dataset written by `mcp/test/fixtures/dataset.ts`. Against the real files the tests check shape, the minimum cell rule, and that the server's rates agree with the pipeline's.
