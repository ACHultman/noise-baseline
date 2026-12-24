import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { Dataset } from "../src/data.js";
import { createServer } from "../src/server.js";

/**
 * The two protocol eras a server has to serve today. The SDK client defaults
 * to the 2025 handshake, so a test that does not ask for 2026-07-28 never
 * exercises it.
 */
export const ERAS = [
  { era: "2026-07-28", mode: { pin: "2026-07-28" }, negotiated: "2026-07-28" },
  { era: "the 2025 handshake", mode: "legacy", negotiated: "2025-11-25" },
] as const;

/** A throwaway directory, removed by the returned function. */
export function scratch(): { dir: string; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "noise-baseline-test-"));
  return { dir, remove: () => { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } };
}

export interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
}

export async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  return (await client.callTool({ name, arguments: args })) as ToolResult;
}

export const textOf = (result: ToolResult): string => result.content.map((block) => block.text ?? "").join("\n");

/**
 * The server and an SDK client in one process, joined by an in-memory pipe.
 * It goes through serveStdio, the same entry the real binary uses, so the
 * era decision is under test too.
 */
export async function connect(dir: string, mode: (typeof ERAS)[number]["mode"] = "legacy"): Promise<{ client: Client; close: () => Promise<void> }> {
  const data = new Dataset(dir);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const handle = serveStdio(() => createServer({ data }), { transport: serverSide });
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode } });
  await client.connect(clientSide);
  return {
    client,
    close: async () => {
      await client.close();
      await handle.close();
    },
  };
}
