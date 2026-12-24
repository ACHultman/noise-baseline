// Copy hyparquet's source into site/vendor, or with --check confirm the copy matches the pinned package.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const from = "node_modules/hyparquet";
const to = "site/vendor/hyparquet";
const version = JSON.parse(readFileSync(join(from, "package.json"), "utf8")).version;
const files = readdirSync(join(from, "src")).filter((f) => f.endsWith(".js"));
const note = `hyparquet ${version}, src/*.js copied unmodified from the npm package. MIT, see LICENSE. scripts/vendor.mjs refreshes and checks this copy.\n`;

if (process.argv.includes("--check")) {
  const problems = [];
  const have = existsSync(to) ? readdirSync(to).filter((f) => f.endsWith(".js")) : [];
  for (const f of files) if (!have.includes(f) || !readFileSync(join(from, "src", f)).equals(readFileSync(join(to, f)))) problems.push(`${f} differs from hyparquet ${version}`);
  for (const f of have) if (!files.includes(f)) problems.push(`${f} is not in hyparquet ${version}`);
  if (readFileSync(join(to, "VERSION"), "utf8") !== note) problems.push("VERSION does not name the pinned version");
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`site/vendor/hyparquet matches hyparquet ${version} (${files.length} files)`);
} else {
  rmSync(to, { recursive: true, force: true });
  for (const f of files) cpSync(join(from, "src", f), join(to, f));
  cpSync(join(from, "LICENSE"), join(to, "LICENSE"));
  writeFileSync(join(to, "VERSION"), note);
  console.log(`copied hyparquet ${version} (${files.length} files)`);
}
