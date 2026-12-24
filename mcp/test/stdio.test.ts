import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ENV_DATA_DIR } from "../src/data.js";
import { SERVER_VERSION } from "../src/server.js";
import { writeDataset } from "./fixtures/dataset.js";
import { ERAS, call, scratch, textOf } from "./helpers.js";

/**
 * The compiled binary over real pipes. Only this level sees the shebang, the
 * arguments, stray output on stdout, where the built file looks for the data
 * and whether the process exits.
 */
const entry = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const run = promisify(execFile);
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== ENV_DATA_DIR)) as Record<string, string>;

describe("the command line", () => {
  it("prints its version and stops", async () => {
    const { stdout } = await run(process.execPath, [entry, "--version"], { env });
    expect(stdout.trim()).toBe(SERVER_VERSION);
  });

  it("prints help that names the environment variable and says what this is not", async () => {
    const { stdout } = await run(process.execPath, [entry, "--help"], { env });
    expect(stdout).toContain(ENV_DATA_DIR);
    expect(stdout).toContain("makes no network requests");
    expect(stdout).toContain("complaints, not sound measurements");
    expect(stdout).toContain("not a City of Vancouver service");
  });

  it("refuses an argument it does not know, with exit code 2", async () => {
    await expect(run(process.execPath, [entry, "--serve"], { env })).rejects.toMatchObject({ code: 2, stderr: expect.stringContaining("unknown argument") as string });
  });

  it("refuses a relative data directory, and one with no manifest, before serving anything", async () => {
    await expect(run(process.execPath, [entry], { env: { ...env, [ENV_DATA_DIR]: "site/data" } })).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("absolute path") as string,
    });
    const empty = scratch();
    try {
      await expect(run(process.execPath, [entry], { env: { ...env, [ENV_DATA_DIR]: empty.dir } })).rejects.toMatchObject({
        code: 1,
        stdout: "",
        stderr: expect.stringContaining("Cannot read manifest.json") as string,
      });
    } finally {
      empty.remove();
    }
  });

  it("writes nothing but JSON-RPC to stdout, and exits when stdin closes", async () => {
    const child = spawn(process.execPath, [entry], { env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    const exited = new Promise<number | null>((done) => child.once("exit", done));
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "raw", version: "0" } } })}\n`);
    await expect.poll(() => stdout.includes("\n")).toBe(true);
    child.stdin.end();
    expect(await exited).toBe(0);
    const lines = stdout.split("\n").filter(Boolean);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: "2.0" });
  });
});

describe.each(ERAS)("the binary over stdio in $era, on the data it ships with", ({ mode, negotiated }) => {
  let client: Client;
  let stderr = "";
  beforeAll(async () => {
    const transport = new StdioClientTransport({ command: process.execPath, args: [entry], env, stderr: "pipe" });
    transport.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode } });
    await client.connect(transport);
  });
  afterAll(async () => {
    await client.close();
  });

  it("negotiates the era and keeps stdout for the protocol", async () => {
    expect(client.getNegotiatedProtocolVersion()).toBe(negotiated);
    await expect.poll(() => stderr).toContain(`noise-baseline ${SERVER_VERSION} on stdio, data through `);
  });

  it("finds site/data/ from the built file and answers from it", async () => {
    const result = await call(client, "count_requests", { category: "noise", area: "Kitsilano", by: "daypart" });
    expect(result.isError, textOf(result)).not.toBe(true);
    expect((result.structuredContent as { rows: unknown[] }).rows).toHaveLength(4);
    expect(textOf(result)).toContain("Contains information licensed under the Open Government Licence – Vancouver.");
  });

  it("answers the tools that take no arguments", async () => {
    for (const name of ["describe_data", "findings"]) {
      const result = await call(client, name);
      expect(result.isError, name).not.toBe(true);
      expect(result.structuredContent, name).toBeDefined();
    }
  });
});

describe("the binary pointed at another data directory", () => {
  it("reads it, and applies the minimum cell rule to it", async () => {
    const work = scratch();
    writeDataset(work.dir);
    const client = new Client({ name: "test", version: "0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], env: { ...env, [ENV_DATA_DIR]: work.dir }, stderr: "ignore" }));
    try {
      const result = await call(client, "count_requests", { category: "noise", by: "year", area: "Cedar", year_from: 2021, year_to: 2023 });
      // The file says 3, 4 and 2.
      expect(result.structuredContent).toMatchObject({ rows: [{ year: 2021, n: null }, { year: 2022, n: null }, { year: 2023, n: null }], total: { n: null, cells_withheld: 3 } });
    } finally {
      await client.close();
      work.remove();
    }
  });
});
