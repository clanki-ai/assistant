import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";

import { chromium, type Page, type Request, type Response } from "playwright-core";

/**
 * Proves that the app works for a new user: `pnpm smoke dev` for the development server,
 * `pnpm smoke start` for a new production build, `pnpm smoke` for both. Needs Google Chrome.
 * Everything it stores goes to a temporary folder, and it ignores the settings in `.env`.
 */
const MODES = ["dev", "start"] as const;
type Mode = (typeof MODES)[number];

const STARTUP_TIMEOUT_MS = 60_000;
const STEP_TIMEOUT_MS = 20_000;
const STOP_TIMEOUT_MS = 8_000;

const repository = dirname(import.meta.dirname);
const home = mkdtempSync(join(tmpdir(), "clanki-smoke-"));
const running = new Set<ChildProcess>();

// Also runs after a crash or Ctrl+C, so it cannot wait for anything.
process.on("exit", () => {
  for (const child of running) {
    signal(child, "SIGKILL");
  }
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
});
for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(name, () => process.exit(1));
}

/** A command and everything it started, the last one last. portless puts the server in a group of its own. */
function getProcessTree(child: ChildProcess): number[] {
  const processes = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  const tree = new Set(child.pid === undefined ? [] : [child.pid]);
  for (const parent of tree) {
    for (const [pid, ppid] of processes) {
      if (pid !== undefined && ppid === parent) {
        tree.add(pid);
      }
    }
  }
  return [...tree];
}

function signal(child: ChildProcess, name: NodeJS.Signals) {
  for (const pid of getProcessTree(child)) {
    try {
      process.kill(pid, name);
    } catch {
      // It has ended already.
    }
  }
}

function run(args: string[], env: Record<string, string>) {
  // Blank settings win over the ones in `.env`.
  const example = parseEnv(readFileSync(join(repository, ".env.example"), "utf8"));
  const blank = Object.fromEntries(Object.keys(example).map((name) => [name, ""]));
  const child = spawn("pnpm", args, {
    cwd: repository,
    // The sign-ins of the developer stay out of reach: Grok's is in `CLANKI_HOME`.
    // Out of reach of Ctrl+C, which would end only a part of the tree that `signal` needs.
    detached: true,
    env: {
      ...process.env,
      ...blank,
      CLANKI_HOME: home,
      CLANKI_VITE_CACHE: join(home, "node_modules/.vite"),
      CLAUDE_CONFIG_DIR: join(home, "claude"),
      PORTLESS: "0",
      PORTLESS_URL: "",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  running.add(child);

  const result = { child, output: "" };
  child.stdout.on("data", (chunk: Buffer) => {
    result.output += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    result.output += chunk.toString();
  });
  child.on("error", (error) => {
    result.output += String(error);
  });
  child.on("close", () => {
    running.delete(child);
  });
  return result;
}

async function stop(child: ChildProcess) {
  assert.ok(running.has(child), "the server had stopped already");
  const closed = once(child, "close");
  signal(child, "SIGTERM");
  await Promise.race([closed, sleep(STOP_TIMEOUT_MS, undefined, { ref: false })]);
  assert.ok(!running.has(child), "the server did not stop when asked");
}

/**
 * Stops the server while it still has a request. Until its process has ended it must keep its port,
 * which another program could take to receive what is meant for the server.
 */
async function checkPortWhileStopping(child: ChildProcess, pid: number, origin: string) {
  const { hostname, port } = new URL(origin);
  const unfinished = connect(Number(port), hostname).on("error", () => undefined);
  unfinished.write(
    `POST /api/session HTTP/1.1\r\nHost: ${hostname}:${port}\r\nContent-Type: application/json\r\nContent-Length: 9\r\n\r\n{`,
  );
  await sleep(200);

  const closed = once(child, "close");
  process.kill(pid, "SIGTERM");
  const answers: number[] = [];
  while (isAlive(pid)) {
    const answer = await fetch(`${origin}/connect`).then(
      ({ status }) => status,
      () => null,
    );
    if (answer === null) {
      assert.ok(hasEnded(pid), "the server gave up its port before it had stopped");
      break;
    }
    answers.push(answer);
    assert.ok(answers.length < STOP_TIMEOUT_MS / 10, "the server did not stop when asked");
    await sleep(10);
  }
  unfinished.destroy();
  await closed;
  // The signal takes a moment to arrive.
  const refused = answers.slice(answers.indexOf(503));
  assert.ok(refused.length > 10, "the server waits for the request");
  assert.deepEqual([...new Set(refused)], [503]);
}

function isAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

/** A process that has ended, or is about to, stays in the list until its parent has noticed. */
function hasEnded(pid: number): boolean {
  const { stdout } = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });
  return stdout.trim() === "" || /[EXZ]/.test(stdout);
}

async function listen(server: Server): Promise<number> {
  await once(server.listen(0, "127.0.0.1"), "listening");
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  return address.port;
}

async function findFreePort(): Promise<number> {
  const probe = createServer();
  const port = await listen(probe);
  await once(probe.close(), "close");
  return port;
}

async function step(name: string, action: () => Promise<unknown>) {
  const start = performance.now();
  const report = (result: string) =>
    console.info(`  ${result}  ${name} (${((performance.now() - start) / 1000).toFixed(1)}s)`);
  try {
    await action();
    report("pass");
  } catch (error) {
    report("FAIL");
    throw error;
  }
}

/** Runs the command that a user runs to get in, next to the server. */
async function createLink(mode: Mode): Promise<string> {
  const command = run(["clanki", "link"], { DATA_DIR: join(home, mode) });
  await once(command.child, "close");
  const link = /http\S+\/connect#\S+/.exec(command.output)?.[0];
  assert.ok(link, command.output);
  return link;
}

async function tryApp(
  page: Page,
  origin: string,
  mode: Mode,
  problems: string[],
  makeLink: () => Promise<string>,
) {
  /** While requests of the page have to fail. */
  let allows401 = false;
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => {
    // Chrome reports every refused request, also the one that asks whether there is a session.
    const { url } = message.location();
    const isSignedOut =
      (url === `${origin}/api/session` || allows401) && message.text().includes("401");
    if (message.type() === "error" && !isSignedOut) {
      problems.push(`${message.text()} (${url})`);
    }
  });

  // These share the session of the page, but do not show up in its console.
  const api = page.request;
  const post = async (path: string, data: unknown) => {
    const response = await api.post(path, { data });
    assert.ok(response.ok(), `POST ${path}: ${response.status()} ${await response.text()}`);
  };

  const link = await makeLink();
  await step(
    "without a session, /entities redirects to the page that explains how to connect",
    async () => {
      await page.goto("/entities");
      await page.waitForURL(`${origin}/connect`);
    },
  );

  await step("a one-time link opens the app, and not a program on [::1]", async () => {
    const received: string[] = [];
    const other = createServer((request, response) => {
      received.push(String(request.url));
      response.end();
    });
    // Not every machine has this address.
    other.on("error", () => undefined).listen(Number(new URL(origin).port), "::1");
    try {
      await page.goto(link);
      await page.waitForURL(`${origin}/`);
      assert.deepEqual(received, []);
    } finally {
      other.closeAllConnections();
      other.close();
    }
  });

  await step("the settings change the theme", async () => {
    await page.goto("/entities?settings=appearance");
    await page.getByRole("button", { name: /^Theme/ }).click();
    await page.getByRole("menuitemradio", { name: "Dark" }).click();
    await page.locator("html[data-theme=dark]").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "hidden" });
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  });

  await step("signing out closes the API", async () => {
    assert.equal((await api.get("/api/entities")).status(), 200);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.waitForURL(`${origin}/connect`);
    assert.equal((await api.get("/api/entities")).status(), 401);
  });

  await step("a used link is refused, and a new one works", async () => {
    const token = new URL(link).hash.slice(1);
    assert.equal((await api.post("/api/session", { data: { link: token } })).status(), 401);
    await page.goto(await makeLink());
    await page.waitForURL(`${origin}/`);
  });

  await step("a session that ends elsewhere closes the page, and a new link opens it", async () => {
    allows401 = true;
    // What the browser reports when its user comes back to the tab.
    const comeBack = () =>
      page.evaluate(
        "void document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))",
      );
    // The app checks its session once it is on screen, and again when its user comes back, but never
    // twice at the same time. So after this answer no check is left that could notice the end early.
    await page.getByRole("link", { name: "Settings" }).waitFor();
    const isCheck = (response: Response) =>
      response.url() === `${origin}/api/session` && response.request().method() === "GET";
    const [check] = await Promise.all([page.waitForResponse(isCheck), comeBack()]);
    await check.finished();
    await api.delete("/api/session", { headers: { origin } });
    await comeBack();
    await page.waitForURL(`${origin}/connect`);
    await page.getByText("pnpm clanki link").waitFor();
    allows401 = false;
    await page.goto(await makeLink());
    await page.getByRole("link", { name: "Settings" }).waitFor();
    await sleep(500);
    assert.equal(page.url(), `${origin}/`);
  });

  await step("a junk link in a connected browser changes nothing, and says so", async () => {
    allows401 = true;
    await page.goto("/connect#junk");
    await page.getByText("This browser already has access").waitFor();
    allows401 = false;
    await page.getByRole("button", { name: "Open Clanki" }).click();
    await page.waitForURL(`${origin}/`);
  });

  await step("signing out everywhere ends every session", async () => {
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Sign out everywhere" }).click();
    await page.waitForURL(`${origin}/connect`);
    assert.equal((await api.get("/api/entities")).status(), 401);
    await page.goto(await makeLink());
    await page.waitForURL(`${origin}/`);
  });

  await step("with a session, the connect page redirects into the app", async () => {
    await page.goto("/connect");
    await page.waitForURL(`${origin}/`);
  });

  await step("the settings offer to connect Gmail", async () => {
    await page.goto("/entities?settings=integrations");
    const key = page.getByLabel("Paste the app password");
    await key.fill("abcd");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await key.waitFor({ state: "detached" });
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Integrations" }).click();
    assert.equal(await key.inputValue(), "", "the app password is still in the form");
  });

  await step("a new row reaches the page and a webhook automation", async () => {
    const received: string[] = [];
    const listener = createServer((request, response) => {
      received.push(`${request.method} ${request.url}`);
      response.end();
    });
    try {
      const url = `http://127.0.0.1:${await listen(listener)}/hook`;
      await post("/api/entities", { name: "order", columns: [{ name: "title", type: "text" }] });
      await post("/api/automations", {
        name: "On order",
        enabled: true,
        definition: {
          version: 1,
          trigger: { type: "row.created", entity: "order" },
          steps: [{ key: "notify", type: "webhook", method: "POST", url }],
        },
      });
      await post("/api/entities/order/rows", { rows: [{ title: "hello" }] });

      await page.goto("/entities/order");
      await page.getByRole("cell", { name: "hello" }).waitFor();
      const deadline = Date.now() + STEP_TIMEOUT_MS;
      while (received.length === 0) {
        assert.ok(Date.now() < deadline, "the webhook never arrived");
        await sleep(50);
      }
      assert.equal(received[0], "POST /hook");
    } finally {
      listener.closeAllConnections();
      listener.close();
    }
  });

  await step("the chat and the settings open, and ask for an AI provider", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("link", { name: "Providers" }).click();
    const claude = page.getByRole("group", { name: "Claude" });
    await claude.getByText(/^(Signed out|Not available)$/).waitFor();
    await page.getByRole("group", { name: "Grok" }).getByText("Signed out").waitFor();
    assert.equal((await api.post("/api/chats", { data: { text: "Hello" } })).status(), 503);
  });

  await step("unknown hosts, foreign origins and private files are refused", async () => {
    // An address, because the development server itself already refuses unknown names.
    const host = `192.0.2.1:${new URL(origin).port}`;
    assert.equal((await api.get("/api/entities", { headers: { host } })).status(), 421);
    const headers = { origin: "http://evil.example" };
    assert.equal((await api.post("/api/entities", { headers, data: {} })).status(), 403);
    if (mode === "dev") {
      assert.equal((await api.get(`/@fs${repository}/.env.example`)).status(), 403);
    }
  });

  if (mode === "start") {
    await step("only the page's own scripts and images load, also on an error page", async () => {
      const response = await page.goto("/entities");
      // The app's icon, an uploaded image, and the same one before it is sent.
      await page.evaluate(`(async () => {
        const icon = await (await fetch("/logo192.png")).blob();
        const data = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(icon);
        });
        for (const src of ["/logo192.png", data, URL.createObjectURL(icon)]) {
          await Object.assign(new Image(), { src }).decode();
        }
      })()`);
      const missing = await api.get("/nope", { headers: { accept: "text/html" } });
      assert.equal(missing.status(), 404);
      for (const headers of [response?.headers(), missing.headers()]) {
        const policy = headers?.["content-security-policy"] ?? "";
        assert.match(policy, /script-src 'self' 'nonce-[^']+';/);
        assert.match(policy, /img-src 'self' data: blob:;/);
        assert.match(policy, /frame-ancestors 'none'/);
      }
    });
  }

  await step("the browser console shows no errors", () => {
    assert.deepEqual(problems, []);
    return Promise.resolve();
  });
}

/** Stands in for Sentry, and keeps what it gets as text. */
async function startReportListener() {
  const reports: string[] = [];
  const server = createServer((request, response) => {
    const add = (chunks: Buffer[]) => {
      reports.push(Buffer.concat(chunks).toString());
      response.setHeader("access-control-allow-origin", "*").end("{}");
    };
    // Leaving a page cuts off what it was sending.
    request.toArray().then(add, () => response.destroy());
  });
  return { reports, server, dsn: `http://public@127.0.0.1:${await listen(server)}/1` };
}

/** Keeps the requests of the page that have no answer yet, to explain a step that takes too long. */
function watchRequests(page: Page) {
  const startedAt = new Map<Request, number>();
  page.on("request", (request) => startedAt.set(request, Date.now()));
  page.on("requestfinished", (request) => startedAt.delete(request));
  page.on("requestfailed", (request) => startedAt.delete(request));
  return () =>
    [...startedAt].map(
      ([request, time]) => `${request.method()} ${request.url()} (${Date.now() - time} ms)`,
    );
}

async function checkReports(page: Page, reports: string[]) {
  await page.goto("/entities?settings=providers");
  await page.getByRole("group", { name: "Grok" }).waitFor();
  const isReported = (text: string) => reports.some((report) => report.includes(text));
  // The page itself, so that the recording is about this request.
  await page.evaluate(`fetch("/api/ai-provider/grok/sign-in-code?in-the-query", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "typed-in-secret" }),
  }).then(() => setTimeout(() => { throw new Error("smoke error"); }))`);
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (!isReported("smoke error") || !isReported("resource.fetch")) {
    assert.ok(Date.now() < deadline, "no recording arrived");
    await sleep(100);
  }
  assert.ok(isReported("sign-in-code"), "the recording does not mention the request");
  assert.ok(!isReported("in-the-query"), "a report has the query of the request");
  assert.ok(isReported('"href":"http'), "the recording does not have the address of the page");
  assert.ok(!isReported("settings=providers"), "a report has the query of the page");
  assert.ok(!isReported("typed-in-secret"), "the recording has the body of the request");
}

async function smoke(mode: Mode) {
  console.info(mode === "dev" ? "pnpm dev" : "pnpm build && pnpm start");
  if (mode === "start") {
    await step("the app builds", async () => {
      const build = run(["build"], {});
      await once(build.child, "close");
      assert.equal(build.child.exitCode, 0, build.output);
    });
  }

  const port = await findFreePort();
  const origin = `http://127.0.0.1:${port}`;
  // Vite allows one development server per checkout. This one runs next to a developer's own.
  const listener = await startReportListener();
  const server = run(mode === "dev" ? ["dev", "--bypass-lock"] : ["start"], {
    PORT: String(port),
    DATA_DIR: join(home, mode),
    // The browser gets this at build time, so only the development server passes it on.
    ...(mode === "dev" ? { VITE_SENTRY_DSN: listener.dsn } : {}),
  });
  const problems: string[] = [];
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ baseURL: origin });
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  const listUnfinished = watchRequests(page);
  try {
    await step("the server starts with an empty data folder", async () => {
      const deadline = Date.now() + STARTUP_TIMEOUT_MS;
      while (
        !(await fetch(`${origin}/connect`).then(
          (r) => r.ok,
          () => false,
        ))
      ) {
        assert.ok(running.has(server.child), "the server stopped");
        assert.ok(Date.now() < deadline, "the server does not answer");
        await sleep(100);
      }
    });
    // Later the last one can be a program that the server started, such as `claude`.
    const serverPid = getProcessTree(server.child).at(-1);
    assert.ok(serverPid !== undefined);
    await tryApp(page, origin, mode, problems, () => createLink(mode));
    if (mode === "dev") {
      await step("an error report has no bodies or queries of requests", () =>
        checkReports(page, listener.reports),
      );
    }
    await (mode === "dev"
      ? step("the server stops when asked", () => stop(server.child))
      : step("the server keeps its port until it has stopped", () =>
          checkPortWhileStopping(server.child, serverPid, origin),
        ));
  } catch (error) {
    console.error(`\nServer output:\n${server.output}`);
    console.error(`Browser errors:\n${problems.join("\n")}\n`);
    console.error(`Unfinished requests of the page:\n${listUnfinished().join("\n")}\n`);
    throw error;
  } finally {
    await browser.close();
    listener.server.close();
    if (running.has(server.child)) {
      signal(server.child, "SIGKILL");
    }
  }
}

const requested = process.argv.slice(2);
const modes = MODES.filter((mode) => requested.length === 0 || requested.includes(mode));
if (requested.length > modes.length) {
  console.error("Usage: pnpm smoke [dev] [start]");
  process.exit(1);
}
try {
  for (const mode of modes) {
    await smoke(mode);
  }
  console.info("Everything works.");
} catch (error) {
  console.error(error);
  process.exit(1);
}
