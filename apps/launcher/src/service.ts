/** The service of the user that keeps the launcher running, with systemd on Linux and launchd on a Mac. */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { currentVersion, launcherLog } from "./paths.ts";
import { describeAgent, describeUnit } from "./service-files.ts";

const UNIT = "clanki.service";
const unitFile = join(homedir(), ".config/systemd/user", UNIT);
const LABEL = "ai.clanki.server";
const agentFile = join(homedir(), "Library/LaunchAgents", `${LABEL}.plist`);

const { uid, username } = userInfo();
const domain = `gui/${uid}`;
/** The service as `launchctl` calls it. */
export const agent = `${domain}/${LABEL}`;

type Service = {
  /** Also starts it again when it runs already. */
  start: () => Promise<void> | void;
  /** Also while the system waits to start it again. */
  isRunning: () => boolean;
  remove: () => Promise<void> | void;
};

function run(program: string, args: string[]) {
  const { status, stdout, stderr, error } = spawnSync(program, args, {
    encoding: "utf8",
    // `su` and `sudo` leave it out, and systemd is not found without it.
    env: { XDG_RUNTIME_DIR: `/run/user/${uid}`, ...process.env },
  });
  return { isDone: status === 0, output: `${stdout}${stderr}`.trim() || String(error ?? "") };
}

function mustRun(program: string, args: string[]) {
  const { isDone, output } = run(program, args);
  if (!isDone) {
    throw new Error(`\`${program} ${args.join(" ")}\` failed: ${output}`);
  }
}

function writeService(file: string, text: string) {
  mkdirSync(dirname(launcherLog), { recursive: true, mode: 0o700 });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const description = {
  command: [join(currentVersion, "node"), join(currentVersion, "launcher/launcher.mjs")],
  log: launcherLog,
};

/** Whether the services of the user run while nobody is logged in. */
const lingers = () =>
  run("loginctl", ["show-user", username, "--property=Linger"]).output === "Linger=yes";

const systemd: Service = {
  start: () => {
    if (!lingers()) {
      run("loginctl", ["--no-ask-password", "enable-linger", username]);
    }
    if (!lingers()) {
      throw new Error(
        `Linux would stop Clanki when you log out. Allow it to stay with this command, and run \`clanki setup\` again:\n\n  sudo loginctl enable-linger ${username}\n`,
      );
    }
    writeService(unitFile, describeUnit(description));
    mustRun("systemctl", ["--user", "daemon-reload"]);
    mustRun("systemctl", ["--user", "enable", UNIT]);
    mustRun("systemctl", ["--user", "restart", UNIT]);
  },
  isRunning: () =>
    ["active", "activating"].includes(run("systemctl", ["--user", "is-active", UNIT]).output),
  remove: () => {
    // Fails when there is none.
    run("systemctl", ["--user", "disable", "--now", UNIT]);
    rmSync(unitFile, { force: true });
    mustRun("systemctl", ["--user", "daemon-reload"]);
  },
};

const hasAgent = () => run("launchctl", ["print", agent]).isDone;

/** `launchctl` does not wait until the server has stopped. */
async function stopAgent() {
  run("launchctl", ["bootout", agent]);
  while (hasAgent()) {
    await sleep(200);
  }
}

const launchd: Service = {
  start: async () => {
    if (!run("launchctl", ["print", domain]).isDone) {
      throw new Error("Log in on the screen of this Mac first, and run `clanki setup` again.");
    }
    await stopAgent();
    writeService(agentFile, describeAgent(LABEL, description));
    mustRun("launchctl", ["bootstrap", domain, agentFile]);
  },
  isRunning: hasAgent,
  remove: async () => {
    await stopAgent();
    rmSync(agentFile, { force: true });
  },
};

export const service = process.platform === "darwin" ? launchd : systemd;
