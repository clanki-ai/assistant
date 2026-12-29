import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import * as Effect from "effect/Effect";

import { loadCheckoutHome } from "@clanki/home";

import { getConfig, getLocalSecret } from "../src/config/index.ts";
import { connectDatabase } from "@clanki/db/connect";
import { isDataDirectoryInUse } from "@clanki/db/lock";
import { Db } from "@clanki/db/service";
import { describeLink, readServerAddress } from "../src/lib/auth/address.ts";
import { createOneTimeLink } from "../src/lib/auth/links.ts";
import { isConnectOn, listRelayDevices } from "../src/lib/connect/devices.ts";
import { createConnectLink } from "../src/lib/connect/link.ts";
import { turnOnConnect } from "../src/lib/connect/turn-on.ts";

/** The last three are for `clanki setup` and `clanki start`. */
const COMMANDS = new Set([
  "link",
  "link --connect",
  "connect",
  "connect --first",
  "wait",
  "address",
]);

/** Null while no server listens. */
async function findServer() {
  const { dataDir } = getConfig();
  const address = readServerAddress(dataDir);
  // Another program may listen on the address meanwhile, and could use the link once Clanki is back.
  return address && (await isDataDirectoryInUse(dataDir)) ? address : null;
}

async function withDatabase<T, E>(work: Effect.Effect<T, E, Db>): Promise<T> {
  const db = await connectDatabase(getConfig().databaseFile);
  try {
    return await Effect.runPromise(
      Effect.provideService(work, Db, { query: (run) => Effect.promise(async () => run(db)) }),
    );
  } finally {
    db.$client.close();
  }
}

/** Only the link when another program reads it. */
function printLink(link: string) {
  process.stdout.write(process.stdout.isTTY ? describeLink(link) : `${link}\n`);
}

/** Writes links to the database, because another program could listen on the port of the server. */
async function main() {
  const command = process.argv.slice(2).join(" ");
  if (!COMMANDS.has(command)) {
    throw new Error("Usage: clanki link | link --connect | connect");
  }
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }
  loadCheckoutHome();

  let address = await findServer();
  if (command === "wait" || command === "address") {
    // Whoever started this decides how long.
    while (!address) {
      await sleep(250);
      address = await findServer();
    }
    if (command === "address") {
      process.stdout.write(`${address.localOrigin}\n`);
    }
    return;
  }
  if (!address) {
    throw new Error(
      `Clanki is not running with the data in ${getConfig().dataDir}. Start it first.`,
    );
  }
  if (command === "link") {
    printLink((await withDatabase(createOneTimeLink(address.baseUrl))).href);
    return;
  }
  if (command === "link --connect") {
    if (!(await withDatabase(isConnectOn))) {
      throw new Error("Connect is off. Turn it on with `clanki connect` first.");
    }
    printLink((await withDatabase(createConnectLink)).href);
    return;
  }
  if (command === "connect --first" && (await withDatabase(listRelayDevices)).length > 0) {
    return;
  }
  const link = await turnOnConnect({
    origin: address.localOrigin,
    secret: getLocalSecret(),
    onSignIn: ({ url, code }) => {
      process.stderr.write(
        `\nOpen this address in a browser on any device and sign in:\n\n  ${url}\n\nContinue there only if the page shows this code: ${code}\nThis waits until you have done that, for at most 10 minutes.\n`,
      );
    },
  });
  printLink(link);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
