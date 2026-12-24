# Fixtures

Recorded from the City of Vancouver Open Data Portal on 2026-12-24. Contains information licensed under the [Open Government Licence – Vancouver](https://opendata.vancouver.ca/pages/licence/).

What was altered:

- `portal/requests_*.parquet` are samples of the two 3-1-1 exports: one row in ten of the request types this project tracks and one in a hundred of the rest, chosen by a hash of the row. Same nine columns as the pipeline downloads. No address or coordinates.
- `portal/*.dataset.json` are the portal's metadata responses cut down to the fields the pipeline reads. `records_count` for the two request datasets is set to the sample's row count.
- `portal/licences.csv` keeps only the business types the pipeline counts.
- `portal/areas.geojson` and `portal/permits.csv` are as downloaded. The permits file is already counts by year, area and type of work.
- `census.json` is the pipeline's own output for the census step, built from Statistics Canada's 2021 Census Profile and boundary services. Adapted from Statistics Canada. This does not constitute an endorsement by Statistics Canada of this product.

Numbers computed from these samples are not findings.
