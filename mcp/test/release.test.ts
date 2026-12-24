import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { SERVER_NAME, SERVER_VERSION } from "../src/server.js";

/**
 * The package is the repository root, shared with the site and the pipeline.
 * These are the parts of it the server depends on, so a change elsewhere
 * that breaks the install fails here first.
 */
const read = (name: string): string => readFileSync(new URL(`../../${name}`, import.meta.url), "utf8");
const pkg = JSON.parse(read("package.json")) as {
  name: string;
  version: string;
  type: string;
  bin: Record<string, string>;
  files: string[];
  engines: { node: string };
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  repository: { url: string };
};
const lock = JSON.parse(read("package-lock.json")) as { name: string; version: string };
/** "owner/repo", from the repository URL in package.json. */
const slug = /github\.com\/([^/]+\/[^/.]+)/.exec(pkg.repository.url)?.[1] ?? "";

describe("release metadata", () => {
  it("has one version: package.json, the lockfile and the server itself", () => {
    expect(SERVER_VERSION).toBe(pkg.version);
    expect(lock).toMatchObject({ name: pkg.name, version: pkg.version });
  });

  it("has one name: the package, its command and the server", () => {
    expect(SERVER_NAME).toBe(pkg.name);
    expect(pkg.bin).toEqual({ [pkg.name]: "mcp/dist/index.js" });
  });

  it("ships the built server and the data it reads, and nothing else", () => {
    expect(pkg.files).toEqual(["mcp/dist", "site/data/*.parquet", "site/data/manifest.json", "site/data/findings.json"]);
    expect(pkg.type).toBe("module");
    expect(pkg.engines.node).toBe(">=22");
    // A git install has no dist/. prepare is what builds it.
    expect(pkg.scripts.prepare).toBe("npm run mcp:build");
  });

  it("has three runtime dependencies, and every version pinned", () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["@modelcontextprotocol/server", "hyparquet", "zod"]);
    for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) expect(version, name).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("pins every install command in the usage doc to this version's tag", () => {
    expect(slug).toBe("ACHultman/noise-baseline");
    const specs = [...read("docs/mcp.md").matchAll(new RegExp(`github:${slug}(#[\\w.-]+)?`, "g"))];
    expect(specs.length).toBeGreaterThan(0);
    // Not one left unpinned, and not a 40-character SHA: npm 10 cannot install those.
    expect(new Set(specs.map((match) => match[1]))).toEqual(new Set([`#v${pkg.version}`]));
  });

  it("makes no network request and starts no process: the source imports nothing that could", () => {
    for (const file of ["index.ts", "server.ts", "data.ts", "query.ts", "findings.ts"]) {
      const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      const imports = [...source.matchAll(/from "([^"]+)"/g)].map((match) => match[1] ?? "");
      for (const name of imports) {
        expect(name, `${file} imports ${name}`).toMatch(/^(\.\/[a-z]+\.js|node:(fs|fs\/promises|os|path|url|crypto)|@modelcontextprotocol\/server(\/stdio)?|zod\/v4|hyparquet)$/);
      }
      expect(source, file).not.toMatch(/\bfetch\(|https?\.request|child_process|node:net|node:http|writeFile|appendFile|mkdir|unlink|\brm\(/);
    }
  });
});
