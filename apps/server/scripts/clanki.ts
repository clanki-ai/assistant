import { existsSync } from "node:fs";

import * as Effect from "effect/Effect";

import { loadCheckoutHome } from "@clanki/home";

import { getConfig } from "../src/config/index.ts";
import { connectDatabase } from "@clanki/db/connect";
import { isDataDirectoryInUse } from "@clanki/db/lock";
import { Db } from "@clanki/db/service";
import { describeLink, readServerAddress } from "../src/lib/auth/address.ts";
import { createOneTimeLink } from "../src/lib/auth/links.ts";

/**
 * `clanki.ts link` prints a link that opens the running Clanki in a browser. It puts the link in the
 * database itself, which takes the same right as reading the local secret. Sending that secret to
 * the server's port could give it to another program that listens there.
 */
async function main() {
  if (process.argv.at(2) !== "link" || process.argv.length !== 3) {
    throw new Error("Usage: pnpm clanki link");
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
  const db = await connectDatabase(databaseFile);
  try {
    const { href: link } = await Effect.runPromise(
      createOneTimeLink(address).pipe(
        Effect.provideService(Db, { query: (run) => Effect.promise(async () => run(db)) }),
      ),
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
