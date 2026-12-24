import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ready = async (page, hash = "") => {
  await page.goto("./" + hash);
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
};

test.beforeEach(async ({ page, baseURL }) => {
  page.errors = [];
  page.external = [];
  page.on("console", (m) => m.type() === "error" && page.errors.push(m.text()));
  page.on("pageerror", (e) => page.errors.push(String(e)));
  page.on("request", (r) => !r.url().startsWith(new URL(baseURL).origin + "/") && page.external.push(r.url()));
});

test.afterEach(async ({ page }) => {
  expect(page.errors, "console errors, including content security policy violations").toEqual([]);
  expect(page.external, "requests to other origins").toEqual([]);
});

test("loads, draws every view and says what it is", async ({ page }) => {
  await ready(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Noise complaints in Vancouver");
  await expect(page.locator(".notice")).toContainText("Not a City of Vancouver service");
  await expect(page.locator(".notice")).toContainText("Data through 20");
  await expect(page.locator("section.view")).toHaveCount(6);
  await expect(page.locator("#v-map path.area")).toHaveCount(22);
  await expect(page.locator("#v-areas figure")).toHaveCount(22);
  for (const id of ["v-map", "v-areas", "v-channel", "v-month", "v-hour", "v-dow"]) {
    const view = page.locator(`#${id}`);
    await expect(view.locator(".summary")).not.toBeEmpty();
    await expect(view.locator("table")).toHaveCount(1);
    await expect(view.locator("pre.sql").first()).toContainText("select");
  }
});

test("filters change the views and the address, and the address restores them", async ({ page }) => {
  await ready(page);
  await page.locator("#f-cat").selectOption("animal");
  await page.getByLabel("Part of day, by time filed").selectOption("night");
  await page.locator("#f-area").selectOption("Kitsilano");
  await page.getByLabel("Map shows").selectOption("resident");
  await expect(page.locator("#v-map h2")).toHaveText("Animal concern by local area");
  await expect(page.locator("#v-area-hour h2")).toContainText("Kitsilano");
  await expect(page.locator("#v-map pre.sql").first()).toContainText("daypart = 'night'");
  expect(page.url()).toContain("cat=animal");
  const url = page.url();
  await page.goto("about:blank");
  await page.goto(url);
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
  await expect(page.locator("#f-area")).toHaveValue("Kitsilano");
  await expect(page.locator("#v-map path.area.selected")).toHaveAttribute("data-area", "Kitsilano");
});

test("a junk address falls back to the defaults", async ({ page }) => {
  await ready(page, "#cat=<script>&y0=1&area=Nowhere&measure=x");
  await expect(page.locator("#f-cat")).toHaveValue("noise");
  await expect(page.locator("#f-area")).toHaveValue("all");
});

test("an area can be chosen from the map with the keyboard", async ({ page }) => {
  await ready(page);
  const area = page.locator('#v-map path[data-area="West End"]');
  await area.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#f-area")).toHaveValue("West End");
  await expect(page.locator('#v-map path[data-area="West End"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#v-map path[data-area="West End"]')).toBeFocused();
});

test("no count from 1 to 9 reaches the page", async ({ page }) => {
  for (const hash of ["", "#cat=short_term_rental&y0=2011&y1=2026&part=night&area=Shaughnessy", "#cat=street_construction&part=morning&area=Unknown"]) {
    await ready(page, hash);
    const small = await page.evaluate(() => window.noiseBaseline.queries.flatMap((q) => q.rows).filter((r) => typeof r.n === "number" && r.n > 0 && r.n < 10));
    expect(small).toEqual([]);
  }
  await expect(page.locator("#v-area-hour")).toContainText("withheld");
});

test("the SQL shown gives the same answer in DuckDB", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "one engine is enough to compare with DuckDB");
  const all = [];
  for (const hash of ["", "#cat=noise&y0=2018&y1=2026&part=night&area=Kitsilano&measure=other", "#cat=animal&y0=2015&y1=2015&part=evening&measure=resident", "#cat=other&area=Unknown"]) {
    await ready(page, hash);
    all.push(...(await page.evaluate(() => window.noiseBaseline.queries)));
  }
  expect(all.length).toBeGreaterThan(20);
  const file = join(mkdtempSync(join(tmpdir(), "nb-")), "queries.json");
  writeFileSync(file, JSON.stringify(all));
  const out = execFileSync("uv", ["run", "python", "scripts/check_queries.py", file, "site/data"], { encoding: "utf8" });
  expect(out).toContain(`${all.length} of ${all.length} queries match DuckDB`);
});

for (const scheme of ["light", "dark"]) {
  test(`axe finds nothing, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await ready(page, "#area=Mount Pleasant&measure=resident");
    for (const d of await page.locator("details").all()) await d.evaluate((el) => (el.open = true));
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes[0]?.target})`)).toEqual([]);
    await page.goto("report.html");
    const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    expect(report.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes[0]?.target})`)).toEqual([]);
  });
}

test("fits a phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await ready(page, "#area=Downtown");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto("report.html");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the report page has its figures, tables and no script", async ({ page }) => {
  await page.goto("report.html");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Noise complaints in Vancouver");
  await expect(page.locator("figure svg")).toHaveCount(3);
  expect(await page.locator("table").count()).toBeGreaterThan(6);
  await expect(page.locator("script")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("{{");
  await expect(page.locator("main")).not.toContainText("[[");
});

test("says so when the data cannot be loaded", async ({ page }) => {
  await page.route("**/data/manifest.json", (r) => r.fulfill({ status: 500, body: "no" }));
  await page.goto("./");
  await expect(page.locator("html")).toHaveAttribute("data-ready", "error");
  await expect(page.locator("#status")).toContainText("could not be loaded");
  page.errors = [];
});
