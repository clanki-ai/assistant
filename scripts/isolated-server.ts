import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { parseEnv } from "node:util";

/** For a server of a checkout that must not use the settings and data of its developer. */
export function getIsolatedEnv(checkout: string, home: string): NodeJS.ProcessEnv {
  // Blank settings win over the ones in `.env`.
  const example = parseEnv(readFileSync(join(checkout, ".env.example"), "utf8"));
  const blank = Object.fromEntries(Object.keys(example).map((name) => [name, ""]));
  return {
    ...process.env,
    ...blank,
    CLANKI_HOME: home,
    CLANKI_VITE_CACHE: join(home, "node_modules/.vite"),
    PORTLESS: "0",
    PORTLESS_URL: "",
  };
}

export async function findFreePort(): Promise<number> {
  const probe = createServer();
  await once(probe.listen(0, "127.0.0.1"), "listening");
  const address = probe.address();
  await once(probe.close(), "close");
  if (typeof address !== "object" || !address) {
    throw new TypeError("The probe does not listen on a port.");
  }
  return address.port;
}

export async function isAnswering(origin: string): Promise<boolean> {
  return fetch(`${origin}/connect`).then(
    ({ ok }) => ok,
    () => false,
  );
}
