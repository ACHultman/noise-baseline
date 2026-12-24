#!/usr/bin/env node
// Call one tool on the built server over stdio and print what came back.
// It is how the example in docs/mcp.md was produced.
//
//   node mcp/scripts/call.mjs count_requests '{"category":"noise","area":"Kitsilano","by":"daypart","year_from":2024,"year_to":2026}'
//   node mcp/scripts/call.mjs findings
//   node mcp/scripts/call.mjs count_requests '{...}' --json     the structured content instead of the text
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const [tool, ...rest] = process.argv.slice(2);
if (!tool) {
  console.error("usage: node mcp/scripts/call.mjs <tool> ['<json arguments>'] [--json]");
  process.exit(2);
}
const json = rest.includes("--json");
const args = JSON.parse(rest.find((arg) => arg !== "--json") ?? "{}");

const entry = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const client = new Client({ name: "call", version: "0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], stderr: "ignore" }));
try {
  const result = await client.callTool({ name: tool, arguments: args });
  if (result.isError) console.log("[isError]");
  console.log(json ? JSON.stringify(result.structuredContent, null, 2) : result.content.map((block) => block.text ?? "").join("\n"));
} finally {
  await client.close();
}
