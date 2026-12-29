/** The command `clanki` of an installed server. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { command, home, ownVersion, programFolder, serverCommands, serverLog } from "./paths.ts";
import { service } from "./service.ts";

const START_TIMEOUT_MS = 60_000;
const LOG_LINES = 15;

const USAGE = `Usage: clanki <command>

  setup           Start Clanki, also after a restart of this computer, and connect your phone
  connect         Connect another device, with the Clanki app
  link            Get a link that opens Clanki in a browser on this computer
  link --connect  Get a link for the Clanki app, once Connect is on
  uninstall       Remove Clanki, but not your data
`;

/** Those that need the settings and the database are with the server. */
async function runServerCommand(args: string[], timeout?: number): Promise<number | null> {
  const child = spawn(process.execPath, [serverCommands, ...args], {
    // It reads the settings in `.env` there.
    cwd: home,
    env: { ...process.env, CLANKI_HOME: home },
    stdio: "inherit",
    timeout,
  });
  await once(child, "exit");
  return child.exitCode;
}

function readEndOfLog(): string {
  return existsSync(serverLog)
    ? readFileSync(serverLog, "utf8").trimEnd().split("\n").slice(-LOG_LINES).join("\n")
    : "";
}

async function waitForServer(how: "wait" | "address") {
  if ((await runServerCommand([how], START_TIMEOUT_MS)) !== 0) {
    throw new Error(
      `Clanki has not started yet. The end of ${serverLog}:\n\n${readEndOfLog()}\n\nIt keeps trying. Run \`clanki setup\` again once this is solved.`,
    );
  }
}

async function setUp(): Promise<number | null> {
  await service.start();
  await waitForServer("wait");
  console.info(`Clanki ${ownVersion} is running, and starts again with this computer.`);
  return runServerCommand(["connect", "--first"]);
}

/** For the desktop app on this computer, which reads the address. A server that runs goes on. */
async function start(): Promise<number> {
  if (!service.isRunning()) {
    await service.start();
  }
  await waitForServer("address");
  return 0;
}

async function uninstall(): Promise<number> {
  await service.remove();
  rmSync(command, { force: true });
  rmSync(programFolder, { recursive: true, force: true });
  console.info(`Clanki is removed. Your data is still in ${home}`);
  return 0;
}

const args = process.argv.slice(2);
try {
  switch (args.join(" ")) {
    case "setup": {
      process.exitCode = (await setUp()) ?? 1;
      break;
    }
    case "start": {
      process.exitCode = await start();
      break;
    }
    case "uninstall": {
      process.exitCode = await uninstall();
      break;
    }
    case "connect":
    case "link":
    case "link --connect": {
      if (!existsSync(join(home, "data"))) {
        throw new Error("Run `clanki setup` first.");
      }
      process.exitCode = (await runServerCommand(args)) ?? 1;
      break;
    }
    default: {
      process.stdout.write(USAGE);
      process.exitCode = args.length === 0 ? 0 : 1;
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
