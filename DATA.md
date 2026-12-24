# Data, licences and attributions

The code in this repository is MIT licensed (see [LICENSE](LICENSE)). That licence does not cover the data the pipeline fetches, the tables it publishes from that data, or the recorded samples in the tests. Those are under the terms below.

## City of Vancouver open data

Contains information licensed under the [Open Government Licence – Vancouver](https://opendata.vancouver.ca/pages/licence/).

What the licence asks for, and where this project does it:

- **Acknowledge the source with the attribution statement and a link to the licence.** The statement above is in the footer of both pages, in the README, in every MCP tool result, in `site/data/manifest.json` and here.
- **No personal information.** The licence does not grant rights to it. The address and coordinate columns of the 3-1-1 data are never requested. Business names and permit applicants are never requested: those two datasets are counted by the portal before download.
- **No official marks, no suggestion of endorsement.** No city logo or crest. Both pages say "Not a City of Vancouver service" at the top. The City of Vancouver has not reviewed or endorsed this.

The data is provided by the city "as is". It can be late, incomplete or wrong, and so can anything derived from it here.

### What I use

| Dataset | Rows on 2026-12-24 | Granularity | Updated | Used for |
| --- | --- | --- | --- | --- |
| `3-1-1-service-requests` | 1,357,132 | One row per request since 2022. Timestamp to the second, in UTC. Local area for most types. Address and coordinates for some types, withheld by the city for others, including both noise types. | Daily for requests since 2022-08-17 | Everything |
| `3-1-1-service-requests-2009-2021` | 2,083,091 | Same columns | Static | Everything |
| `local-area-boundary` | 22 | Polygons | Static | The map, the census step, who borders whom |
| `issued-building-permits` | 53,114 | One row per permit since 2017, with address and applicant. I take counts by year, local area and type of work. | Daily | A proxy for construction activity |
| `business-licences` | 208,366 | One row per licence since 2024, with business name and address. I take counts by year, local area, type and status. | Daily | A proxy for where restaurants, bars and venues are |

The exact request URLs, retrieval times, byte counts and SHA-256 checksums of each download are in [`site/data/manifest.json`](site/data/manifest.json) under `sources`.

### What else is on the portal, and why I do not use it

I read the catalogue of all 203 datasets on 2026-12-24.

- **`3-1-1-contact-centre-metrics`** (daily calls offered, handled, abandoned) and **`3-1-1-inquiry-volume`** (monthly inquiries by department and channel). City-wide only, and inquiries are not service requests. No noise category.
- **`noise-control-areas`**: three polygons where the noise by-law sets different limits. Zoning for the by-law, not enforcement. There is no dataset of noise by-law inspections, tickets or outcomes.
- **`business-licences-2013-to-2024`** and **`business-licences-1997-to-2012`**: the local area column is empty in every row of the 2013 to 2024 file, so it cannot be counted by area without geocoding addresses, which I will not do. Licence categories were also rebuilt in May 2024, from over 500 to under 100.
- **`census-local-area-profiles-2021`** (and 2016, 2011, 2006, 2001): exactly the table this project needs. The portal entry has no records. It links to CSV and XLS files on `webtransfer.vancouver.ca`, which answers scripts with a Cloudflare block page (HTTP 403). I treated that as a decision by the city and did not disguise the request. See the next section for what I did instead.
- **`storefronts-inventory`**, **`cultural-spaces`**: named businesses and venues at addresses. A venue-level view is what this project avoids.
- Street, transit and traffic datasets (`public-streets`, `truck-routes`, `rapid-transit-stations`, `intersection-traffic-movement-counts`): real sources of noise that nobody files a 3-1-1 request about. They would support a noise exposure model, which is a different project from reading the complaint record. Not used.
- **`animal-control-inventory-*`**, **`parking-tickets-*`**, **`graffiti`**: not about noise.

### What the city changed or withheld

- For both noise types, and for animal, private property and short-term rental concerns, the `address`, `latitude`, `longitude` and `geom` fields are empty. The dataset description says "Address data of some selected service request types is not disclosed to provide privacy protection." The local area is published.
- There is no complainant, no free text and no case identifier.
- The case system was replaced on 2022-08-17. Many request types start or end that day.
- Types the city has retired are prefixed "ZZ OLD".

## Statistics Canada

Adapted from Statistics Canada, Census Profile, 2021 Census of Population, and 2021 Census cartographic boundary files. This does not constitute an endorsement by Statistics Canada of this product.

Used under the [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/reference/licence).

- Dissemination area boundaries from the 2021 cartographic boundary service (`geo.statcan.gc.ca`), one request.
- Census Profile counts for 1,018 dissemination areas from the Census Profile web service (`api.statcan.gc.ca`): population, dwellings, structural type of dwelling, tenure. 26 requests of 40 areas each.
- Totals for the Vancouver census subdivision and Musqueam 2, to check the sum.

Each dissemination area is given to the local area that holds most of its land. 41 of the 1,018 straddle a boundary, with 26,719 residents between them. The 22 areas sum to 662,789 people, against 663,894 published for Vancouver and Musqueam 2 together, a difference of 0.17%. Statistics Canada rounds small-area counts at random to a multiple of five, and tenure comes from a 25% sample, so these figures will not match the city's own tabulation exactly. They are close enough for a denominator and I would not quote them to the last digit.

The census does not change, so the result is committed as [`data/reference/census_2021.json`](data/reference/census_2021.json) and reused. `uv run noise-baseline all --refresh-census` rebuilds it.

## The published tables

The Parquet files in `site/data/` are counts derived from the sources above. The city's licence applies to them. Use them with the attribution statement.

## Test fixtures

`tests/fixtures/portal/` holds a sample of rows as the portal publishes them, under the same licence. [`tests/fixtures/README.md`](tests/fixtures/README.md) says how they were cut down.

## Software shipped in the site

[hyparquet](https://github.com/hyparam/hyparquet) 1.35.3 (MIT), copied unmodified into `site/vendor/hyparquet/` with its licence. Text uses the system font. There is no base map.
