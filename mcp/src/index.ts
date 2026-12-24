#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { Dataset, ENV_DATA_DIR, dataDir } from "./data.js";
import { SERVER_NAME, SERVER_VERSION, createServer } from "./server.js";

const HELP = `${SERVER_NAME} ${SERVER_VERSION}
Counts of noise-related 3-1-1 service requests in Vancouver, from city open data.
It speaks MCP over stdio and is meant to be started by an MCP client, not run by hand.

Usage: ${SERVER_NAME} [--version | --help]

Environment:
  ${ENV_DATA_DIR}   Read the data files from this directory instead of
                            the ones shipped with the package. An absolute path,
                            or one starting with ~/.

The server reads aggregate files shipped with it. It makes no network requests
and writes nothing. These are complaints, not sound measurements, and it is
not a City of Vancouver service.

https://github.com/ACHultman/noise-baseline
`;

function main(): void {
  const args = process.argv.slice(2);
  // No process.exit() after these: it can cut off output still on its way down a pipe.
  if (args[0] === "--version" || args[0] === "-v") {
    process.stdout.write(`${SERVER_VERSION}\n`);
    return;
  }
  if (args[0] === "--help" || args[0] === "-h") {
    process.stdout.write(HELP);
    return;
  }
  if (args.length > 0) {
    // Starting anyway would leave a typo waiting on stdin for a client that is not there.
    process.stderr.write(`${SERVER_NAME}: unknown argument ${JSON.stringify(args[0])}. Try --help.\n`);
    process.exitCode = 2;
    return;
  }

  // One dataset for the life of the process, shared by every connection. The
  // manifest is read now, because the tool schemas are built from it. The
  // tables are read when a tool first needs them.
  const data = new Dataset(dataDir());

  // serveStdio reads the client's opening message and serves whichever
  // protocol era it speaks: 2026-07-28, or the 2025 initialize handshake.
  // It also closes when stdin does, which is how a client says goodbye.
  const handle = serveStdio(() => createServer({ data }), {
    onerror: (error) => {
      console.error(`${SERVER_NAME}: ${error.message}`);
    },
  });

  // stdout belongs to the protocol. Anything for a human goes to stderr.
  console.error(`${SERVER_NAME} ${SERVER_VERSION} on stdio, data through ${data.manifest.dataThrough} from ${data.dir}`);

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void handle.close().finally(() => process.exit(0));
    });
  }
}

try {
  main();
} catch (error) {
  console.error(`${SERVER_NAME}: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
