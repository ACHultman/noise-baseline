// Load the explorer and the report in a real browser, from any address, and report what happened:
// every request, where it went, how many bytes, how long until the page was ready, and whether
// the page said what it must. Exits 1 if anything is off.
//
//   node scripts/check-live.mjs https://achultman.github.io/noise-baseline/
import { chromium } from "@playwright/test";
import { gzipSync } from "node:zlib";

const base = process.argv[2] ?? "https://achultman.github.io/noise-baseline/";
const origin = new URL(base).origin;
const problems = [];
const browser = await chromium.launch();

async function visit(path, check) {
  const page = await browser.newPage();
  const requests = [];
  page.on("console", (m) => m.type() === "error" && problems.push(`${path}: console error: ${m.text()}`));
  page.on("pageerror", (e) => problems.push(`${path}: ${e}`));
  page.on("response", async (r) => {
    const body = await r.body().catch(() => Buffer.alloc(0));
    requests.push({ url: r.url(), status: r.status(), bytes: body.length, gzip: gzipSync(body).length, encoding: r.headers()["content-encoding"] ?? "none" });
  });
  const started = Date.now();
  const response = await page.goto(new URL(path, base).href, { waitUntil: "load" });
  if (!response?.ok()) problems.push(`${path}: HTTP ${response?.status()}`);
  await check(page);
  const ms = Date.now() - started;
  await page.waitForLoadState("networkidle");
  const outside = requests.filter((r) => !r.url.startsWith(origin));
  if (outside.length) problems.push(`${path}: requests to other origins: ${outside.map((r) => r.url).join(", ")}`);
  const failed = requests.filter((r) => r.status >= 400);
  if (failed.length) problems.push(`${path}: failed requests: ${failed.map((r) => `${r.status} ${r.url}`).join(", ")}`);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  if (!csp?.startsWith("default-src 'none'")) problems.push(`${path}: no strict content security policy`);
  const sum = (k) => requests.reduce((a, r) => a + r[k], 0);
  const encodings = [...new Set(requests.map((r) => r.encoding))].join(", ");
  console.log(`${path || "(explorer)"}: ${requests.length} requests, ${sum("bytes").toLocaleString()} bytes, ${sum("gzip").toLocaleString()} if gzipped, ready in ${ms} ms, served as: ${encodings}`);
  const kind = (r) => (r.url.includes("/vendor/") ? "parquet reader (hyparquet)" : r.url.includes("/data/") ? "data" : "page, style and script");
  for (const k of ["page, style and script", "parquet reader (hyparquet)", "data"]) {
    const part = requests.filter((r) => kind(r) === k);
    if (part.length) console.log(`  ${k}: ${part.length} files, ${part.reduce((a, r) => a + r.bytes, 0).toLocaleString()} bytes, ${part.reduce((a, r) => a + r.gzip, 0).toLocaleString()} gzipped`);
  }
  await page.close();
}

await visit("", async (page) => {
  await page.waitForFunction(() => document.documentElement.dataset.ready, null, { timeout: 30000 }).catch(() => {});
  const ready = await page.evaluate(() => document.documentElement.dataset.ready);
  if (ready !== "true") problems.push(`explorer did not become ready (${ready})`);
  const notice = await page.locator(".notice").textContent();
  if (!/Not a City of Vancouver service/.test(notice)) problems.push("explorer: the notice is missing");
  const through = notice.match(/Data through (\d{4}-\d{2}-\d{2})/)?.[1];
  console.log(`  data through ${through}`);
  if (!through) problems.push("explorer: no data date");
  const areas = await page.locator("#v-map path.area").count();
  if (areas !== 22) problems.push(`explorer: ${areas} areas on the map, expected 22`);
  const small = await page.evaluate(() => window.noiseBaseline.queries.flatMap((q) => q.rows).filter((r) => typeof r.n === "number" && r.n > 0 && r.n < 10).length);
  if (small) problems.push(`explorer: ${small} counts below the minimum cell size`);
});
await visit("report.html", async (page) => {
  const h1 = await page.locator("h1").textContent();
  if (!/Noise complaints in Vancouver/.test(h1)) problems.push("report: wrong heading");
  if ((await page.locator("figure svg").count()) !== 3) problems.push("report: figures missing");
  if (await page.locator("script").count()) problems.push("report: has a script");
});
await browser.close();
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("ok");
