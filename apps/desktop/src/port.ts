import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";

/** Below the ports that systems hand out to outgoing connections, so it is likely to stay free. */
const FIRST_PORT = 20_000;
const LAST_PORT = 32_000;

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => {
      probe.close(() => resolve(true));
    });
  });
}

export async function findFreePort(): Promise<number> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const port = FIRST_PORT + Math.floor(Math.random() * (LAST_PORT - FIRST_PORT));
    if (await isFree(port)) {
      return port;
    }
  }
  throw new Error(`No free port between ${FIRST_PORT} and ${LAST_PORT}.`);
}

/**
 * Picks a port at the first start and keeps it. Browser storage, such as the theme, belongs to
 * the address including the port. So a port that is taken later is an error, not a reason to move.
 */
export async function loadOrPickPort(file: string): Promise<number> {
  if (existsSync(file)) {
    const port = Number(readFileSync(file, "utf8"));
    if (Number.isInteger(port) && port >= 1024 && port <= 65_535) {
      return port;
    }
  }
  const port = await findFreePort();
  writeFileSync(file, `${port}\n`);
  return port;
}
