# Changelog

## Unreleased

- The manifest records a checksum of each table's rows. The weekly refresh compares those, so it commits only when the data changed and not when the same rows were encoded differently on another machine.

## 0.1.0 (2026-12-24)

First release.

- Pipeline: polite cached downloads from the City of Vancouver Open Data Portal and Statistics Canada, schema and vocabulary checks that stop the run on drift, normalisation in DuckDB, twelve published Parquet tables with a minimum cell size of 10, provenance with checksums, a generated data dictionary.
- Analysis: descriptive tables, a negative binomial regression of noise requests by area and year with clustered errors, a within-area model for construction permits, Moran's I on the residuals, four robustness checks. Written up in `REPORT.md`, rendered from computed findings.
- Explorer: static site with filters, a map of the 22 local areas, small multiples, and the SQL behind every chart, checked against DuckDB in tests.
- MCP server: read-only, stdio, over the published tables.
- Data through 2026-12-23.
