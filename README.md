# noise-baseline

[![CI](https://github.com/ACHultman/noise-baseline/actions/workflows/ci.yml/badge.svg)](https://github.com/ACHultman/noise-baseline/actions/workflows/ci.yml)

What Vancouver's 3-1-1 data can and cannot say about noise. A pipeline that downloads the city's service requests, checks them and counts them; a written analysis of the result; and an explorer that runs in the browser.

**The explorer: https://achultman.github.io/noise-baseline/** · [The report](REPORT.md) ([as a page](https://achultman.github.io/noise-baseline/report.html))

It is not a City of Vancouver service. The data records complaints. Nobody measured a sound.

<!-- findings:start -->
**One finding.** Noise requests doubled between 2016 and 2019: 2,628 to 5,296. Requests by phone and e-mail fell 36% over the same years. The rise came through the web form and app, which first took noise reports in July 2017, and 52% of it was filed between 22:00 and 07:00, when the phone line takes almost nothing. **The caveat:** I cannot tell new complainers from people who used to phone, and nothing here shows whether the city got louder. The data counts complaints.

Others, each argued in the [report](REPORT.md):

- The hour on a request is the hour it was filed. Before online reporting, 0.2% of noise requests were opened at night. Since 2018, 28%.
- In 2024 "construction noise" requests fell 55% and general noise requests rose 11%. Online reports had stopped arriving under the construction type. Together they fell 9%.
- Strathcona has the most noise requests per resident. It also files the most of everything else, and ranks 8th of 22 when noise is measured against that.
- Two things that are not noise, how much an area reports in general and how many of its homes are in apartment buildings, remove 76% of the unexplained spread between areas in noise requests per resident.
- Years with more demolition and new-building permits in an area do not have more noise requests there (rate ratio 1.00 per doubling, 95% interval 0.93 to 1.08).

Data through 2026-12-23.
<!-- findings:end -->

## Why

I am building [noise-log](https://github.com/ACHultman/noise-log), an app for keeping a record of noise on your own phone. It has a designed, unbuilt option to pool reduced records into a shared map. Before that exists I wanted to know what the official record already shows, how much of it is an artifact of how complaints are collected, and what a crowd map would have to add to be worth building. This is that baseline. Sections 10 and 11 of the report say how the pilot should be judged against it, written before there is any pilot data to fit the test to.

## Data sources

From the [City of Vancouver Open Data Portal](https://opendata.vancouver.ca/). Contains information licensed under the [Open Government Licence – Vancouver](https://opendata.vancouver.ca/pages/licence/).

| Dataset | What I take | How fresh |
| --- | --- | --- |
| [3-1-1 service requests](https://opendata.vancouver.ca/explore/dataset/3-1-1-service-requests/) (2022 on) and [2009 to 2021](https://opendata.vancouver.ca/explore/dataset/3-1-1-service-requests-2009-2021/) | Type, department, open timestamp, close date, status, closure reason, channel, local area. Never the address or coordinates. About 3.4 million rows on 2026-12-24. | The current file is refreshed daily by the city. The archive is static. |
| [Issued building permits](https://opendata.vancouver.ca/explore/dataset/issued-building-permits/) | Counts by year, local area and type of work, computed by the portal. No permit row is downloaded. | Daily. Starts in 2017. |
| [Business licences](https://opendata.vancouver.ca/explore/dataset/business-licences/) | Counts by year, local area, business type and status, computed by the portal. No business is downloaded. | Daily. 2024 on. |
| [Local area boundary](https://opendata.vancouver.ca/explore/dataset/local-area-boundary/) | The 22 polygons. | Static. |

From Statistics Canada, under the [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/reference/licence): 2021 Census Profile counts and boundaries for 1,018 dissemination areas, summed to the 22 local areas. Adapted from Statistics Canada, Census Profile, 2021 Census of Population, and 2021 Census cartographic boundary files. This does not constitute an endorsement by Statistics Canada of this product.

The city publishes its own census profile by local area, but only on a file host that refuses scripts. I did not work around that. [DATA.md](DATA.md) has the details, what else is on the portal, and what is not.

A scheduled run refreshes the data every Monday. If any check fails, nothing is committed and the site keeps the last good data. The page shows the date the data runs to.

## Method

1. **Download** politely: one request at a time, 1.1 seconds apart, cached on disk, with a User-Agent that names this repository. Ten requests to the portal for a full refresh.
2. **Check** every source against what the code expects, before and after downloading: field names and types, the licence, row counts, the 22 area names, and that the noise types are still receiving requests. Any drift stops the run with nothing published.
3. **Normalise** into one table in DuckDB, in Vancouver time. That table has one row per request. It stays on the machine.
4. **Count** by category, area, year, part of day, hour, weekday and channel, into twelve small Parquet tables. A count from 1 to 9 is withheld.
5. **Analyse**: descriptive tables, a negative binomial regression of noise requests by area and year, a within-area model for construction permits, a spatial check on the residuals, four robustness checks. Every choice is listed in the report.
6. **Render** the report, this README's findings and the site page from the computed numbers. A test fails if a statistic is typed into the prose by hand.

Python for the pipeline, because the models need statsmodels and the census step needs shapely; DuckDB for everything tabular. Versions are pinned in `uv.lock`. The site is plain HTML, CSS and JavaScript with no build step. Node is used for the browser tests and the MCP server.

## What the data cannot say

- **How loud, what, or for how long.** There are two noise types and neither says what the sound was.
- **When.** The timestamp is when the request was opened. The phone line opens almost none at night.
- **Where, below a local area.** The city withholds the address for noise requests. So does this project, for every type.
- **Anything in the street.** There is no request type for traffic, aircraft or sirens. Noise reported to the police is not in 3-1-1.
- **Who.** No complainant identifier, rightly. Ten requests may be ten households or one.
- **Whether noise changed.** Every large movement in the series lines up with a change in how requests are collected or labelled.

## The explorer

Filters for category, years, part of day and local area. A map of the 22 areas, a small chart for each area over time, and city-wide charts by channel, month, hour and weekday. Every chart has a sentence that says what it shows, a table of its numbers, and the SQL behind it.

I measured DuckDB-WASM for the browser and did not use it: 35.9 MB of WebAssembly, 8.1 MB gzipped, to query 131 kB of Parquet. The page reads the Parquet files with [hyparquet](https://github.com/hyparam/hyparquet) and sums them in about a hundred lines of JavaScript. The SQL shown for each chart is generated from the same query object, and a test runs every statement the page shows through real DuckDB and compares the answers. Paste one into DuckDB yourself and it reads the same file.

The whole explorer is 42 requests and 384 kB (159 kB gzipped), all from its own origin. No cookies, no analytics, no fonts, no map tiles: the map is 22 SVG paths. The content security policy is `default-src 'none'` with `'self'` for scripts, styles, images and data. The report page has no script at all. Both pass axe in Chromium, Firefox and WebKit, in light and dark.

## Privacy

This data is about people complaining about their neighbours. The rules, with reasons, are in [docs/privacy.md](docs/privacy.md). In short: only what the city publishes; nothing finer than a local area; no count from 1 to 9 anywhere, in the files, the explorer or the MCP server; businesses counted by area and never named; areas listed alphabetically and never ranked as "noisiest".

## MCP server

The same tables, for an assistant.

```sh
npx -y --allow-git=root github:ACHultman/noise-baseline#v0.1.0
```

That starts a read-only MCP server over stdio that answers from the Parquet files in this repository. It has four tools: `describe_data`, `count_requests`, `area_profile` and `findings`. It makes no network requests and writes nothing. It applies the minimum cell rule itself, so a count from 1 to 9 does not come out even if a file had one. Every result says that these are complaints and not measurements, that the hour is the hour of filing, and carries both attribution statements. It will not go below a local area and it does not rank areas. It scores 100 on [mcp-pedant](https://github.com/ACHultman/mcp-pedant). Usage, an example and the limits are in [docs/mcp.md](docs/mcp.md).

I built it because the caveats matter more than the counts, and a model reading a CSV does not get the caveats. It is built from [careful-mcp-server](https://github.com/ACHultman/careful-mcp-server).

## Reproduce

```sh
uv sync
uv run noise-baseline all            # uses data/raw if present, else downloads about 70 MB
uv run noise-baseline all --refresh  # download again
uv run pytest                        # pipeline, drift, minimum cell rule, report numbers
npm ci && npx playwright install
npm run mcp:check                    # MCP server: lint, types, 88 tests, packed-install smoke test
npm run test:e2e                     # explorer in three engines, axe, SQL against DuckDB
npm run serve                        # the site at http://127.0.0.1:4391/
SITE_URL=https://achultman.github.io/noise-baseline/ npm run test:e2e   # the same tests on the deployed site
npm run check:live                   # requests, bytes and timing of the deployed site
```

`data/raw/` and the row-level table in `data/build/` are not committed. The published tables in `site/data/` are, with their checksums in `site/data/manifest.json`. Column meanings are in [docs/data-dictionary.md](docs/data-dictionary.md).

## Licence

Code: MIT, Adam Hultman. See [LICENSE](LICENSE). The data is not mine and is not covered by that licence: see [DATA.md](DATA.md).
