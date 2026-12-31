/**
 * Installs the archive in `dist/server` and runs it as a service of the system, which is why this only
 * runs on a machine of CI: it uses the home folder of the user.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { run } from "@clanki/bundle";

assert.ok(process.env.CI, "This installs a service, so it only runs in CI.");

const output = join(import.meta.dirname, "../../../dist/server");
// Not the default, so that everything has to find it.
const home = join(homedir(), "clanki data");
const program = join(home, "server");
const PORT = 23_460;
const origin = `http://127.0.0.1:${PORT}`;
const RESTART_TIMEOUT_MS = 30_000;
const UPDATE_TIMEOUT_MS = 60_000;
/** Longer than the system takes to start the launcher again. */
const BUSY_MS = 8_000;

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

const findServer = () =>
  spawnSync("pgrep", ["-f", `${program}/.*/host.mjs`], { encoding: "utf8" }).stdout.trim();

/** Which versions have an icon in the menu bar. */
const findIcons = () =>
  spawnSync("pgrep", ["-fl", `${program}/.*/launcher/Clanki`], { encoding: "utf8" })
    .stdout.split("\n")
    .flatMap((line) => /versions\/([^/]+)\//.exec(line)?.[1] ?? []);

execFileSync("sh", [join(output, "install.sh")], {
  env: { ...process.env, CLANKI_HOME: home, CLANKI_DOWNLOAD_URL: `file://${output}` },
  stdio: "inherit",
});
// Nothing listens there, because CI has no account to sign in with.
writeFileSync(join(home, ".env"), `PORT=${PORT}\nCONNECT_RELAY=ws://127.0.0.1:9\n`);

// Later releases, which only this machine sees.
const releases = mkdtempSync(join(tmpdir(), "clanki-releases-"));
const url = `file://${releases}`;
process.env.CLANKI_DOWNLOAD_URL = url;
if (process.platform === "darwin") {
  execFileSync("launchctl", ["setenv", "CLANKI_DOWNLOAD_URL", url]);
} else {
  execFileSync("systemctl", ["--user", "set-environment", `CLANKI_DOWNLOAD_URL=${url}`]);
}

const builtVersion = readdirSync(output, { withFileTypes: true }).find((entry) =>
  entry.isDirectory(),
)?.name;
assert.ok(builtVersion);
const archiveName = `clanki-server-${process.platform}-${process.arch}`;
const archive = `${archiveName}.tar.gz`;
const smallArchive = `${archiveName}-without-node-${process.version}.tar.gz`;

/** The same as the build but for its version, and with another server when `source` has one. */
async function make(version: string, source?: string, file = archive) {
  const made = mkdtempSync(join(tmpdir(), "clanki-release-"));
  const folder = join(made, version);
  cpSync(join(output, builtVersion ?? ""), folder, { recursive: true });
  if (source !== undefined) {
    writeFileSync(join(folder, "server/dist/installed.mjs"), source);
  }
  if (file === smallArchive) {
    rmSync(join(folder, "node"));
  }
  await run("tar", ["--gzip", "-cf", file, version], made);
  rmSync(folder, { recursive: true });
  const hash = createHash("sha256")
    .update(readFileSync(join(made, file)))
    .digest("hex");
  writeFileSync(join(made, `${file}.sha256`), `${hash}  ${file}\n`);
  writeFileSync(
    join(made, "clanki-server.json"),
    JSON.stringify({
      version,
      notes: "<ul><li>Faster</li></ul>",
      releasedAt: "2026-01-02T03:04:05Z",
    }),
  );
  return made;
}

/** In place of the one before it. */
function publish(made: string) {
  for (const file of readdirSync(releases)) {
    rmSync(join(releases, file));
  }
  cpSync(made, releases, { recursive: true });
}

// It breaks the database first. The session is in there, so an answer shows that the copy is back.
const BREAK = 'import { writeFileSync } from "node:fs"; writeFileSync("data/clanki.db", "broken");';
const busyFile = join(home, "busy");
// All at once, because packing them takes a while.
const [broken, busy, withoutNode] = await Promise.all([
  make("99.0.0", `${BREAK} process.exit(1);`),
  make(
    "99.0.1",
    `import { mkdirSync } from "node:fs"; mkdirSync(${JSON.stringify(busyFile)});
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${BUSY_MS}); ${BREAK}`,
  ),
  make("99.0.2", undefined, smallArchive),
]);

// Before the server starts, which looks for a version soon after. Setting up waits longer for Connect.
publish(broken);
const setup = clanki("setup");
assert.match(setup.stdout, /is running/);
assert.match(setup.stderr, /Connect cannot be reached/);
assert.equal(await getStatus("/connect"), 200);
assert.equal(await getStatus("/api/entities"), 401);

// What the desktop app runs. It must not disturb a server that runs.
const running = findServer();
assert.equal(clanki("start").stdout, `${origin}\n`);
assert.equal(findServer(), running);

const link = new URL(clanki("link").stdout.trim());
const session = await fetch(`${origin}/api/session`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  // Only an app may update the server.
  body: JSON.stringify({ link: link.hash.slice(1), app: "iPhone" }),
});
assert.equal(session.status, 200);
const token = /"token":"([^"]+)"/.exec(await session.text())?.[1];
assert.ok(token);

/** The system then starts the launcher again. */
async function kill(file = "host.mjs") {
  const killed = findServer();
  assert.ok(killed);
  execFileSync("pkill", ["-KILL", "-f", `${program}/.*/${file}`]);
  // By its process, because the system can be so quick that there is no moment without an answer.
  const deadline = Date.now() + RESTART_TIMEOUT_MS;
  while (["", killed].includes(findServer()) || (await getStatus("/connect")) !== 200) {
    assert.ok(Date.now() < deadline, "the system did not start the server again");
    await sleep(250);
  }
}

const askUpdate = (method = "GET") =>
  fetch(`${origin}/api/desktop-update`, {
    method,
    headers: { authorization: `Bearer ${token}` },
  }).then(
    (response) => response.text(),
    () => "",
  );
async function waitForUpdate(expected: RegExp) {
  const end = Date.now() + UPDATE_TIMEOUT_MS;
  let answer = "";
  while (!expected.test(answer)) {
    assert.ok(Date.now() < end, `the server did not answer ${expected}, but: ${answer}`);
    await sleep(500);
    answer = await askUpdate();
  }
  console.info(answer);
}
async function startUpdate(version: string) {
  await waitForUpdate(new RegExp(`"version":"${version}","notes":"• Faster"`));
  assert.match(await askUpdate("POST"), new RegExp(version));
}

const hasFailed = new RegExp(`"current":"${builtVersion}".*"hasFailed":true`);
await startUpdate("99.0.0");
await waitForUpdate(hasFailed);

// The launcher dies while the new version is busy, which must not go on after the copy is back.
publish(busy);
// It looks for a version soon after it starts.
await kill();
await startUpdate("99.0.1");
while (!existsSync(busyFile)) {
  await sleep(50);
}
await kill("launcher.mjs");
await waitForUpdate(hasFailed);
await sleep(BUSY_MS);
assert.match(await askUpdate(), hasFailed);

// Without Node, and with no other archive to get it from.
publish(withoutNode);
await kill();
await startUpdate("99.0.2");
await waitForUpdate(/"current":"99.0.2","version":null/);
const getNode = (version: string) => statSync(join(program, "versions", version, "node")).ino;
assert.equal(getNode("99.0.2"), getNode(builtVersion), "the update has a Node of its own");
const newLauncher = `${program}/versions/99.0.2/launcher/launcher.mjs`;
assert.equal(spawnSync("pgrep", ["-f", newLauncher]).status, 0, "the old launcher goes on");
if (process.platform === "darwin") {
  assert.deepEqual(
    findIcons(),
    ["99.0.2"],
    "the menu bar does not have one icon, of the new version",
  );
}
// From the link to the version in use.
await kill();
assert.match(await askUpdate(), /"current":"99.0.2"/);
assert.deepEqual(
  readdirSync(join(home, "data")).filter((name) => name.includes("update")),
  [],
);

assert.equal(clanki("uninstall").status, 0);
assert.equal(await getStatus("/connect"), null, "the server still runs");
assert.deepEqual(findIcons(), [], "the icon is still in the menu bar");
assert.ok(!existsSync(program));
assert.ok(existsSync(join(home, "data/clanki.db")), "the data is gone");
console.info("Everything works.");
