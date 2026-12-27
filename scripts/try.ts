import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { isAnswering, findFreePort, getIsolatedEnv } from "./isolated-server.ts";
import {
  createFolder,
  findFolder,
  findProcess,
  getFiles,
  startProcess,
  stopTryServer,
  stopTryServers,
} from "./try-servers.ts";

const USAGE = `Usage: pnpm try            starts this branch
       pnpm try --before   also starts origin/main next to it
       pnpm try stop       stops them and deletes their data`;
const STARTUP_TIMEOUT_MS = 60_000;
const LOG_LINES = 40;

const worktree = realpathSync(dirname(import.meta.dirname));
type Name = "branch" | "main";

const getCheckout = (name: Name, folder: string) =>
  name === "main" ? getFiles(folder).checkout : worktree;
const getNode = (checkout: string) => join(checkout, "node_modules/.bin/node");
const readOrigin = (folder: string) =>
  `http://127.0.0.1:${readFileSync(getFiles(folder).port, "utf8")}`;

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: worktree, encoding: "utf8", stdio: "pipe" }).trim();
}

async function installMain(folder: string) {
  const { checkout } = getFiles(folder);
  git("worktree", "add", "--detach", checkout, "origin/main");
  const setup = join(checkout, "scripts/setup-worktree.ts");
  const installation = startProcess(folder, process.execPath, [setup], { cwd: checkout });
  await once(installation, "exit");
  if (installation.exitCode !== 0) {
    throw new Error("The dependencies could not be installed.");
  }
}

async function start(name: Name, folder: string) {
  if (name === "main") {
    await installMain(folder);
  }
  const { home, log, port: portFile } = getFiles(folder);
  const checkout = getCheckout(name, folder);
  const port = String(await findFreePort());
  writeFileSync(portFile, port);
  // Not `pnpm dev`, so that the process is the server itself.
  startProcess(folder, getNode(checkout), ["apps/server/bin/dev.ts"], {
    cwd: checkout,
    env: { ...getIsolatedEnv(checkout, home), PORT: port, LOG_FILE: log },
  }).unref();

  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (!(await isAnswering(readOrigin(folder)))) {
    if (findProcess(folder) === null) {
      throw new Error("The server stopped.");
    }
    if (Date.now() > deadline) {
      throw new Error(`The server does not answer after ${STARTUP_TIMEOUT_MS / 1000} seconds.`);
    }
    await sleep(200);
  }
}

/** In the format of `curl`, which leaves out the port. */
async function saveCookies(folder: string) {
  const { home, cookies } = getFiles(folder);
  const origin = readOrigin(folder);
  const response = await fetch(`${origin}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: readFileSync(join(home, "data/local-secret"), "utf8").trim() }),
  });
  const [, name, value] = /^([^=]+)=([^;]+)/.exec(response.headers.get("set-cookie") ?? "") ?? [];
  if (!response.ok || name === undefined || value === undefined) {
    throw new Error(`Signing in failed with status ${response.status}.`);
  }
  const line = ["127.0.0.1", "FALSE", "/", "FALSE", "0", name, value].join("\t");
  writeFileSync(cookies, `# Netscape HTTP Cookie File\n${line}\n`, { mode: 0o600 });
}

function createLink(name: Name, folder: string): string {
  const checkout = getCheckout(name, folder);
  return execFileSync(getNode(checkout), ["apps/server/scripts/clanki.ts", "link"], {
    cwd: checkout,
    env: getIsolatedEnv(checkout, getFiles(folder).home),
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
}

async function describe(name: Name, folder: string, note = ""): Promise<string> {
  const { cookies, log } = getFiles(folder);
  await saveCookies(folder);
  const title =
    name === "main"
      ? `Before: origin/main at ${git("-C", getCheckout(name, folder), "rev-parse", "--short", "HEAD")}`
      : "This branch";
  return `${title}${note}
  Address  ${readOrigin(folder)}
  Link     ${createLink(name, folder)}
  Cookies  ${cookies}
  Log      ${log}
`;
}

function readEndOfLog(folder: string): string {
  try {
    return readFileSync(getFiles(folder).log, "utf8")
      .trimEnd()
      .split("\n")
      .slice(-LOG_LINES)
      .join("\n");
  } catch {
    return "(no log)";
  }
}

const started: Name[] = [];

async function open(name: Name): Promise<string> {
  const known = findFolder(worktree, name);
  if (known !== null && findProcess(known) !== null) {
    return describe(name, known, " (was already running, and keeps its data)");
  }
  await stopTryServer(worktree, name);

  started.push(name);
  const folder = createFolder(worktree, name);
  try {
    await start(name, folder);
    return await describe(name, folder);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const title = name === "main" ? "origin/main" : "This branch";
    throw new Error(
      `${title} did not start. ${reason}\n\nEnd of its log:\n${readEndOfLog(folder)}`,
      {
        cause: error,
      },
    );
  }
}

async function openAll(names: Name[]) {
  const interrupted = Promise.withResolvers<never>();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => interrupted.reject(new Error("Interrupted.")));
  }
  try {
    const texts = await Promise.race([
      Promise.all(names.map((name) => open(name))),
      interrupted.promise,
    ]);
    console.info(`${texts.join("\n")}
A link works once. Run \`pnpm try\` again for a new one, and \`pnpm try stop\` when you are done.
Make requests with \`curl -b <Cookies> <Address>/api/entities\`.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    await Promise.all(started.map((name) => stopTryServer(worktree, name)));
    // What was still starting next to it must not go on.
    process.exit(1);
  }
}

const command = process.argv.slice(2).join(" ");
if (command === "stop") {
  const names = await stopTryServers(worktree);
  console.info(
    names.length === 0
      ? "Nothing was running."
      : `Stopped and deleted the data of: ${names.join(", ")}.`,
  );
} else if (command === "" || command === "--before") {
  await openAll(command === "" ? ["branch"] : ["branch", "main"]);
} else {
  console.error(USAGE);
  process.exitCode = 1;
}
