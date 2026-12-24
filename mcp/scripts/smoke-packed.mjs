#!/usr/bin/env node
// Pack the project the way npm would ship it, install the tarball somewhere
// clean, and use what got installed: --version through the bin shim, then a
// real session in both protocol eras against the data inside the package.
// This is the test that notices a file missing from "files" in package.json,
// which for this server includes the Parquet files. In Node, not bash, so it
// runs on Windows.
//
//   npm run mcp:smoke
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const root = fileURLToPath(new URL("../..", import.meta.url));
const windows = process.platform === "win32";
// npm and the bin shims are .cmd files on Windows, which need a shell to start.
const run = (command, args, options = {}) => execFileSync(command, args, { encoding: "utf8", shell: windows, ...options });
const { name, version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const work = mkdtempSync(join(tmpdir(), `${name}-smoke-`));
try {
  // `npm pack` runs the prepare script, so the tarball is built from this source.
  const tarball = run("npm", ["pack", "--silent", "--pack-destination", work], { cwd: root }).trim().split(/\r?\n/).at(-1);
  writeFileSync(join(work, "package.json"), JSON.stringify({ name: "smoke", private: true }));
  run("npm", ["install", "--silent", "--no-audit", "--no-fund", `./${tarball}`], { cwd: work });

  const installed = join(work, "node_modules", name);
  // The package is the server and its data. The site, the pipeline and the tests stay behind.
  const top = readdirSync(installed).sort();
  assert.deepEqual(top, ["LICENSE", "README.md", "mcp", "package.json", "site"].filter((entry) => existsSync(join(installed, entry))), `unexpected files in the package: ${top.join(", ")}`);
  assert.deepEqual(readdirSync(join(installed, "mcp")), ["dist"]);
  assert.deepEqual(readdirSync(join(installed, "site")), ["data"]);
  const data = readdirSync(join(installed, "site", "data"));
  assert.ok(data.includes("manifest.json") && data.includes("findings.json"), "manifest.json and findings.json are in the package");
  assert.ok(data.every((file) => file.endsWith(".parquet") || file === "manifest.json" || file === "findings.json"), `only data files: ${data.join(", ")}`);
  // Three runtime dependencies and whatever they bring. Nothing from devDependencies.
  for (const dev of ["typescript", "vitest", "eslint", "@playwright/test", "hyparquet-writer"]) {
    assert.ok(!existsSync(join(work, "node_modules", dev)), `${dev} was installed with the package`);
  }

  const shim = join(work, "node_modules", ".bin", windows ? `${name}.cmd` : name);
  const reported = run(windows ? `"${shim}"` : shim, ["--version"], { cwd: work }).trim();
  assert.equal(reported, version, "--version from the installed bin");

  const entry = join(installed, "mcp", "dist", "index.js");
  // No override: the installed server has to find the data inside its own package.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "NOISE_BASELINE_DATA_DIR"));
  for (const mode of [{ pin: "2026-07-28" }, "legacy"]) {
    const client = new Client({ name: "smoke", version: "0" }, { versionNegotiation: { mode } });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], env, cwd: work, stderr: "ignore" }));
    try {
      assert.deepEqual(client.getServerVersion()?.version, version);
      const described = await client.callTool({ name: "describe_data", arguments: {} });
      assert.notEqual(described.isError, true, JSON.stringify(described.content));
      const area = described.structuredContent.areas[0];
      const counted = await client.callTool({ name: "count_requests", arguments: { category: "noise", area, by: "daypart" } });
      assert.notEqual(counted.isError, true, JSON.stringify(counted.content));
      assert.equal(counted.structuredContent.rows.length, described.structuredContent.dayparts.length);
      for (const row of counted.structuredContent.rows) assert.ok(row.n === null || row.n === 0 || row.n >= described.structuredContent.minimum_cell.size);
      const profile = await client.callTool({ name: "area_profile", arguments: { area } });
      assert.notEqual(profile.isError, true, JSON.stringify(profile.content));
      const findings = await client.callTool({ name: "findings", arguments: {} });
      assert.notEqual(findings.isError, true, JSON.stringify(findings.content));
      console.log(`ok: ${client.getNegotiatedProtocolVersion()} session against the installed package, four tools answered`);
    } finally {
      await client.close();
    }
  }
  console.log(`ok: ${tarball} installs, reports ${reported}, reads its own data and serves both protocol eras`);
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
