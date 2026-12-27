import { existsSync } from "node:fs";

import * as Effect from "effect/Effect";

import { loadCheckoutHome } from "@clanki/home";

import { getConfig } from "../src/config/index.ts";
import { connectDatabase } from "@clanki/db/connect";
import { isDataDirectoryInUse } from "@clanki/db/lock";
import { Db } from "@clanki/db/service";
import { describeLink, readServerAddress } from "../src/lib/auth/address.ts";
import { createOneTimeLink } from "../src/lib/auth/links.ts";
import { requestAccount } from "../src/lib/connect/account.ts";
import { isConnectOn } from "../src/lib/connect/devices.ts";
import { createConnectLink } from "../src/lib/connect/link.ts";

const COMMANDS = ["link", "link --connect", "connect sign-in"];

/** Writes to the database, because another program could listen on the port of the server. */
async function main() {
  const command = process.argv.slice(2).join(" ");
  if (!COMMANDS.includes(command)) {
    throw new Error(`Usage: pnpm clanki ${COMMANDS.join(" | ")}`);
  }
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }
  loadCheckoutHome();

  const { dataDir, databaseFile } = getConfig();
  const address = readServerAddress(dataDir);
  if (!address || !existsSync(databaseFile)) {
    throw new Error(`No Clanki has run with the data in ${dataDir}. Start it first.`);
  }
  // Another program may listen on the address meanwhile, and could use the link once Clanki is back.
  if (!(await isDataDirectoryInUse(dataDir))) {
    throw new Error(`Clanki is not running with the data in ${dataDir}. Start it first.`);
  }
  if (command === "connect sign-in") {
    const { url, code } = await Effect.runPromise(requestAccount);
    process.stdout.write(
      `Open this address in a browser on any device and sign in:\n\n  ${url}\n\nContinue there only if the page shows this code: ${code}\nIt works for 10 minutes. Once Connect is on, Clanki connects within a minute after that.\n`,
    );
    return;
  }
  const db = await connectDatabase(databaseFile);
  try {
    const { href: link } = await Effect.runPromise(
      Effect.gen(function* () {
        if (command === "link") {
          return yield* createOneTimeLink(address);
        }
        if (!(yield* isConnectOn)) {
          return yield* Effect.die(
            new Error("Connect is off. Turn it on in Settings of the desktop app first."),
          );
        }
        return yield* createConnectLink;
      }).pipe(Effect.provideService(Db, { query: (run) => Effect.promise(async () => run(db)) })),
    );
    // Only the link when another program reads it.
    process.stdout.write(process.stdout.isTTY ? describeLink(link) : `${link}\n`);
  } finally {
    db.$client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
