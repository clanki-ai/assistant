import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

import type { Page } from "playwright-core";

import {
  createAccount,
  launchAgain,
  launchDesktop,
  launchThroughScript,
  launchUntilExit,
  post,
} from "./harness.ts";

/**
 * Proves that the built desktop app works, from an empty data directory: create the account, add an
 * entity and a row, see them in the window. Also checks what the window must refuse, and that the
 * app takes its server along when it quits. With `--visible`, the window appears on the screen.
 */
const visible = process.argv.includes("--visible");

// A folder inside a file.
const broken = launchUntilExit({ CLANKI_HOME: import.meta.filename });
assert.equal(
  broken.status,
  1,
  "a hidden app that fails to start exits instead of showing a dialog",
);
assert.match(broken.stderr, /EEXIST/);
const userHome = mkdtempSync(join(tmpdir(), "clanki-user-"));
const homeless = launchUntilExit({ CLANKI_HOME: "", HOME: userHome });
assert.equal(homeless.status, 1, "a hidden app without a home of its own exits without a dialog");
assert.match(homeless.stderr, /Set CLANKI_HOME/);
const orphan = launchUntilExit({
  CLANKI_HOME: mkdtempSync(join(tmpdir(), "clanki-desktop-")),
  CLANKI_DESKTOP_LAUNCHER: "999999999",
});
assert.equal(orphan.status, 1, "a hidden app exits when its launcher was gone before it started");
await checkKilledLauncher();
await checkKilledLauncher("--dev-server");

const { app, page, home, screenshot } = await launchDesktop({ visible });
const messages: string[] = [];
app.on("console", (message) => messages.push(message.text()));

try {
  const origin = new URL(page.url()).origin;
  console.info(`Started at ${origin} (stored in ${home})`);
  const screenshots = [await screenshot("1-empty")];

  await createAccount(page);
  await post(page, "/api/entities", {
    name: "parcel",
    columns: [
      { name: "sender", type: "text" },
      { name: "status", type: "text" },
    ],
  });
  await post(page, "/api/entities/parcel/rows", {
    rows: [{ sender: "Bookshop", status: "Out for delivery" }],
  });

  await page.goto(`${origin}/entities`);
  await page.getByRole("link", { name: /parcel/ }).click();
  await page.getByRole("cell", { name: "Out for delivery" }).waitFor();
  screenshots.push(await screenshot("2-row"));

  await checkName();
  await checkErrorPage(origin);
  await checkLinks();
  await checkWebRtc();
  await checkNameLookups();
  // Last, because Playwright keeps waiting for the navigation that this blocks.
  await checkRestrictions(origin);

  assert.deepEqual(await getVisibility(), [visible]);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide());
  launchAgain(home, visible);
  assert.deepEqual(await getVisibility(), [visible], "a second launch shows the window it has");

  await app.close();
  await assert.rejects(fetch(origin), "the server stops with the app");
  console.info(["Everything works. Screenshots:", ...screenshots].join("\n"));
} catch (error) {
  await screenshot("failed").catch(() => undefined);
  await app.close();
  console.error(messages.join("\n"));
  console.error(`Failed. See ${home} for logs and screenshots.`);
  throw error;
}

/** One entry per window. */
function getVisibility(): Promise<boolean[]> {
  return app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((window) => window.isVisible()),
  );
}

/** Kills the script that started a hidden app, which must not keep running unseen, nor its server. */
async function checkKilledLauncher(...options: string[]): Promise<void> {
  const { launcher, getAppPid, findPage } = await launchThroughScript(...options);
  try {
    let shown: Page | undefined;
    await waitFor(async () => {
      shown = await findPage();
      return shown?.url().startsWith("http") === true;
    }, "a script starts the app");
    const url = shown?.url() ?? "";
    // After a click, a page may ask to stay open. The development server may reload it meanwhile.
    if (options.length === 0) {
      await shown?.waitForLoadState();
      await shown?.evaluate(() => {
        window.addEventListener("beforeunload", (event) => event.preventDefault());
      });
      await shown?.mouse.click(5, 5);
    }

    launcher.kill("SIGKILL");
    await waitFor(() => getAppPid() === null, "a hidden app quits when its launcher is killed");
    await waitFor(
      () =>
        fetch(url).then(
          () => false,
          () => true,
        ),
      "its server stops too",
    );
  } finally {
    launcher.kill("SIGKILL");
    const pid = getAppPid();
    if (pid) {
      process.kill(pid, "SIGKILL");
    }
  }
}

/** Acts as a script that untrusted text managed to run in the page. */
async function checkRestrictions(origin: string): Promise<void> {
  const found = await page.evaluate(async () => {
    const policyViolations: string[] = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      policyViolations.push(event.effectiveDirective);
    });
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- it has to run in the page
    const isRefused = (attempt: Promise<unknown>) =>
      attempt.then(
        () => false,
        () => true,
      );
    const script = document.createElement("script");
    script.textContent = "window.inlineScriptRan = true";
    document.body.append(script);
    const image = new Image();
    image.src = "https://www.google.com/favicon.ico";

    return {
      hasNode: "require" in window || "process" in window || "electron" in window,
      requestRefused: await isRefused(fetch("https://example.com/", { mode: "no-cors" })),
      imageRefused: await isRefused(image.decode()),
      microphoneRefused: await isRefused(navigator.mediaDevices.getUserMedia({ audio: true })),
      notifications: Notification.permission,
      inlineScriptRan: "inlineScriptRan" in window,
      // Two policies apply, so some are reported twice.
      policyViolations: [...new Set(policyViolations)].toSorted(),
    };
  });
  assert.deepEqual(found, {
    hasNode: false,
    requestRefused: true,
    imageRefused: true,
    microphoneRefused: true,
    notifications: "denied",
    inlineScriptRan: false,
    policyViolations: ["connect-src", "img-src", "script-src-elem"],
  });

  await page.evaluate(() => window.location.assign("https://example.com/navigation"));
  await waitForMessage("Blocked navigation to https://example.com/navigation");
  await page.waitForTimeout(500);
  assert.ok(await page.getByRole("cell", { name: "Out for delivery" }).isVisible());
  assert.equal(new URL(page.url()).origin, origin, "the page stays on the app's address");
}

/** What the system calls the app. It takes that from other places than the window's title. */
async function checkName(): Promise<void> {
  const { name, packaged, title } = await app.evaluate(({ app: electron, BrowserWindow }) => ({
    name: electron.name,
    packaged: electron.isPackaged,
    title: BrowserWindow.getAllWindows()[0]?.getTitle(),
  }));
  assert.deepEqual({ name, packaged, title }, { name: "Clanki", packaged: false, title: "Clanki" });
  if (process.platform === "darwin") {
    const pid = `#${app.process().pid}`;
    const info = execFileSync("/usr/bin/lsappinfo", ["info", "-only", "name", pid]);
    assert.match(String(info), /"Clanki"/, "macOS calls the app Clanki");
  }
}

/** Breaks the server for a moment. The page must say so in words, and recover. */
async function checkErrorPage(origin: string): Promise<void> {
  const back = page.url();
  const logFile = join(home, "logs/desktop-server.log");
  const database = new DatabaseSync(join(home, "data/ontology.db"));
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  database.exec("PRAGMA legacy_alter_table = ON; ALTER TABLE user RENAME TO user_away");
  try {
    const response = await page.goto(`${origin}/login`);
    assert.equal(response?.status(), 500);
    assert.match(response.headers()["content-security-policy"] ?? "", /script-src 'self' 'nonce-/);
    await page.getByRole("heading", { name: "Clanki could not start this page" }).waitFor();
    const text = await page.locator("body").innerText();
    assert.ok(text.includes(logFile), "the page says where the log is");
    assert.doesNotMatch(text, /no such table|SQL|\bat /, "the page shows no internals");
    assert.match(readFileSync(logFile, "utf8"), /no such table/, "the log has the reason");
    await screenshot("3-error");
  } finally {
    database.exec("ALTER TABLE user_away RENAME TO user");
    database.close();
  }
  await page.getByRole("link", { name: "Try again" }).click();
  await page.getByLabel("Password").waitFor();
  await page.context().addCookies(cookies);
  await page.goto(back);
  await page.getByRole("cell", { name: "Out for delivery" }).waitFor();
}

/** Links that would have reached the browser. */
function getOpened(): string[] {
  return messages.filter((text) => text.startsWith("Not opened: "));
}

/** A link leaves the app only after a click or a press of Enter, and only one each time. */
async function checkLinks(): Promise<void> {
  if (visible) {
    await app.evaluate(({ shell }) => {
      shell.openExternal = (url) => Promise.resolve(console.info(`Not opened: ${url}`));
    });
  }
  // Longer than a click counts.
  await page.waitForTimeout(1_500);
  await page.evaluate(() => {
    window.open("https://example.com/script");
    window.open("mailto:script@example.com");
    const button = document.createElement("button");
    button.textContent = "Open links";
    // On top of everything in the page.
    button.style.cssText = "position: fixed; inset: 0 auto auto 0; z-index: 9999";
    button.addEventListener("click", () => {
      window.open("file:///etc/hosts");
      window.open("https://example.com/first");
      window.open("https://example.com/second");
    });
    document.body.prepend(button);
    button.click();
  });
  await waitForMessage("Blocked opening https://example.com/second");
  assert.deepEqual(getOpened(), [], "a script opens no links");

  const button = page.getByRole("button", { name: "Open links" });
  await button.click();
  await waitFor(() => getOpened().length > 0, "a click opens a link");
  // Holding a key down repeats it.
  for (let press = 0; press < 3; press++) {
    await page.keyboard.down("Enter");
    await page.waitForTimeout(100);
  }
  await page.keyboard.up("Enter");
  await waitFor(() => getOpened().length > 1, "Enter opens a link");
  await page.waitForTimeout(500);
  assert.deepEqual(getOpened(), Array(2).fill("Not opened: https://example.com/first"));
  assert.equal(app.windows().length, 1, "no window was added");
}

/** WebRTC has its own way to the network, which no rule for requests applies to. */
async function checkWebRtc(): Promise<void> {
  const received: string[] = [];
  const udp = createSocket("udp4", () => received.push("udp"));
  const tcp = createServer((socket) => {
    received.push("tcp");
    socket.destroy();
  });
  udp.bind(0, "127.0.0.1");
  tcp.listen(0, "127.0.0.1");
  await Promise.all([once(udp, "listening"), once(tcp, "listening")]);
  const tcpAddress = tcp.address();
  assert.ok(typeof tcpAddress === "object" && tcpAddress);

  await page.evaluate(
    async ([udpPort, tcpPort]) => {
      const login = { username: "stolen", credential: "data" };
      const connection = new RTCPeerConnection({
        iceServers: [
          { urls: `stun:127.0.0.1:${udpPort}` },
          { urls: `turn:127.0.0.1:${udpPort}?transport=udp`, ...login },
          { urls: `turn:127.0.0.1:${tcpPort}?transport=tcp`, ...login },
        ],
      });
      connection.createDataChannel("data");
      await connection.setLocalDescription();
    },
    [udp.address().port, tcpAddress.port] as const,
  );
  await page.waitForTimeout(2_000);
  udp.close();
  tcp.close();
  assert.deepEqual([...new Set(received)], [], "WebRTC reaches nothing");
}

/** Looking up a name tells it to a DNS server, so a script could put data in one. */
async function checkNameLookups(): Promise<void> {
  const file = join(home, "network-log.json");
  await app.evaluate(({ session }, path) => session.defaultSession.netLog.startLogging(path), file);
  await page.evaluate(async () => {
    const link = document.createElement("link");
    link.rel = "dns-prefetch";
    link.href = "https://prefetch.clanki.invalid";
    document.head.append(link);

    const urls = ["turn:turn.clanki.invalid:3478?transport=tcp", "turns:turns.clanki.invalid:5349"];
    const connection = new RTCPeerConnection({
      iceServers: [{ urls, username: "stolen", credential: "data" }],
    });
    connection.createDataChannel("data");
    await connection.setLocalDescription();
  });
  await page.waitForTimeout(2_000);
  await app.evaluate(({ session }) => session.defaultSession.netLog.stopLogging());
  const names = readFileSync(file, "utf8").match(/\w+\.clanki\.invalid/g) ?? [];
  assert.deepEqual([...new Set(names)], [], "the page looks up no names");
}

function waitForMessage(text: string): Promise<void> {
  return waitFor(() => messages.some((message) => message.includes(text)), `reports: ${text}`);
}

async function waitFor(
  condition: () => boolean | Promise<boolean>,
  expectation: string,
): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!(await condition())) {
    assert.ok(Date.now() < deadline, `Expected: ${expectation}`);
    await sleep(50);
  }
}
