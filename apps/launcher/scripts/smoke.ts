/**
 * Installs the archive in `dist/server` and runs it as a service of the system, which is why this only
 * runs on a machine of CI: it uses the home folder of the user.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

assert.ok(process.env.CI, "This installs a service, so it only runs in CI.");

const output = join(import.meta.dirname, "../../../dist/server");
const home = join(homedir(), ".clanki");
const program = join(home, "server");
const PORT = 23_460;
const origin = `http://127.0.0.1:${PORT}`;
const RESTART_TIMEOUT_MS = 30_000;

function clanki(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(join(homedir(), ".local/bin/clanki"), args, {
    encoding: "utf8",
  });
  console.info(`$ clanki ${args.join(" ")}\n${stdout}${stderr}`);
  return { status, stdout, stderr };
}

const getStatus = (path: string) =>
  fetch(`${origin}${path}`).then(
    ({ status }) => status,
    () => null,
  );

execFileSync("sh", [join(output, "install.sh")], {
  env: { ...process.env, CLANKI_DOWNLOAD_URL: `file://${output}` },
  stdio: "inherit",
});
// Nothing listens there, because CI has no account to sign in with.
writeFileSync(join(home, ".env"), `PORT=${PORT}\nCONNECT_RELAY=ws://127.0.0.1:9\n`);

const setup = clanki("setup");
assert.match(setup.stdout, /is running/);
assert.match(setup.stderr, /Connect cannot be reached/);
assert.equal(await getStatus("/connect"), 200);
assert.equal(await getStatus("/api/entities"), 401);

const link = new URL(clanki("link").stdout.trim());
const session = await fetch(`${origin}/api/session`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ link: link.hash.slice(1) }),
});
assert.equal(session.status, 204);

const findServer = () =>
  spawnSync("pgrep", ["-f", `${program}/.*/host.mjs`], { encoding: "utf8" }).stdout.trim();
const killed = findServer();
assert.ok(killed);
execFileSync("pkill", ["-KILL", "-f", `${program}/.*/host.mjs`]);
// By its process, because the system can be so quick that there is no moment without an answer.
const deadline = Date.now() + RESTART_TIMEOUT_MS;
while (["", killed].includes(findServer()) || (await getStatus("/connect")) !== 200) {
  assert.ok(Date.now() < deadline, "the system did not start the server again");
  await sleep(250);
}

assert.equal(clanki("uninstall").status, 0);
assert.equal(await getStatus("/connect"), null, "the server still runs");
assert.ok(!existsSync(program));
assert.ok(existsSync(join(home, "data/clanki.db")), "the data is gone");
console.info("Everything works.");
