# Security

## Reporting

Report a vulnerability privately through GitHub: [Report a vulnerability](https://github.com/ACHultman/noise-baseline/security/advisories/new). Please do not open a public issue for it.

Treat these as security reports too:

- A figure on the site, in the published files or from the MCP server that lets you pick out a household or a named business.
- A count from 1 to 9 anywhere in what is published.

I maintain this in my spare time. I will answer when I can and I make no promise about how fast.

## What there is to attack

Not much, on purpose.

- **The site** is static files on GitHub Pages. No server of mine, no accounts, no cookies, no forms that send anything. The content security policy is `default-src 'none'` with `'self'` for scripts, styles, images and data. The filters live in the URL fragment and are parsed against fixed lists before use. Nothing from the URL is written into the page as HTML.
- **The pipeline** makes GET requests to two publishers, the City of Vancouver portal and Statistics Canada, with no credentials. It treats what comes back as data: Parquet, CSV and JSON are parsed, checked against the expected schema and never executed. SQL is built from constants in the code. Values from downloaded files are not spliced into SQL.
- **The MCP server** is a local process that speaks MCP on stdin and stdout. It reads the aggregate files that ship in its own package, or in the directory named by `NOISE_BASELINE_DATA_DIR`, which has to be an absolute path. It opens no socket, starts no process and writes no file; a test fails if the source imports anything that could. Tool arguments are checked against strict schemas whose enums and bounds come from the manifest, and no argument is ever a path or a file name. Each Parquet file is checked against the SHA-256 in the manifest, capped in size and rows, and every string in it has to be one the manifest lists. The minimum cell rule is applied to every cell on read and to every sum on the way out. What it does not defend against: whoever can write to the data directory, since they can rewrite the manifest too; subtraction across results, which can narrow a withheld count exactly as it can from the published files; and the install path, since `npx` from git clones the repository, installs its dependencies including the development ones, and runs the TypeScript compiler on your machine. Pin a tag.
- **The scheduled refresh** runs in GitHub Actions with a token that can push to this repository and deploy Pages. It installs pinned dependencies from lockfiles.

## Supported versions

The latest release.
