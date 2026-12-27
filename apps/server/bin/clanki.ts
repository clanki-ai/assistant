#!/usr/bin/env node
import { OLDEST_NODE } from "./oldest-node.ts";

/** Imports nothing else at first, because an older Node fails on the rest before it can say why. */
if (Number.parseInt(process.versions.node, 10) < OLDEST_NODE) {
  console.error(
    `Clanki needs Node ${OLDEST_NODE} or newer, and this is ${process.versions.node}. Install a newer one from https://nodejs.org and try again.`,
  );
  process.exit(1);
}

await import("./package.ts");
