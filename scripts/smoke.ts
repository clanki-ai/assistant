import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";

import { chromium, type Page, type Request, type Response } from "playwright-core";

import { OLDEST_NODE } from "../apps/server/bin/oldest-node.ts";

const PARTS = ["dev", "start", "package"] as const;
type Mode = Exclude<(typeof PARTS)[number], "package">;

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

/** The newest last. Not the process group, because portless puts the server in one of its own. */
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

function run(
  args: string[],
  env: Record<string, string>,
  { command = "pnpm", cwd = repository } = {},
) {
  // Blank settings win over the ones in `.env`.
  const example = parseEnv(readFileSync(join(repository, ".env.example"), "utf8"));
  const blank = Object.fromEntries(Object.keys(example).map((name) => [name, ""]));
  const child = spawn(command, args, {
    cwd,
    // Out of reach of Ctrl+C, which would end only a part of the tree that `signal` needs.
    detached: true,
    env: {
      ...process.env,
      ...blank,
      // Out of reach of the developer's sign-ins. Grok's is in `CLANKI_HOME`.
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

async function finish(command: ReturnType<typeof run>) {
  await once(command.child, "close");
  assert.equal(command.child.exitCode, 0, command.output);
}

async function stop(child: ChildProcess) {
  assert.ok(running.has(child), "the server had stopped already");
  const closed = once(child, "close");
  signal(child, "SIGTERM");
  await Promise.race([closed, sleep(STOP_TIMEOUT_MS, undefined, { ref: false })]);
  assert.ok(!running.has(child), "the server did not stop when asked");
}

/** Until its process has ended, the server must keep its port, which another program could take. */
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
  for (;;) {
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

async function waitUntilItAnswers(child: ChildProcess, origin: string) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (
    !(await fetch(`${origin}/connect`).then(
      (r) => r.ok,
      () => false,
    ))
  ) {
    assert.ok(running.has(child), "the server stopped");
    assert.ok(Date.now() < deadline, "the server does not answer");
    await sleep(100);
  }
}

async function readLink(command: ReturnType<typeof run>): Promise<string> {
  await once(command.child, "close");
  const link = /http\S+\/connect#\S+/.exec(command.output)?.[0];
  assert.ok(link, command.output);
  return link;
}

const createLink = (mode: Mode) =>
  readLink(run(["clanki", "link"], { DATA_DIR: join(home, mode) }));

async function tryApp(
  page: Page,
  origin: string,
  mode: Mode,
  problems: string[],
  makeLink: () => Promise<string>,
) {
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
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await page.locator("html.dark").waitFor();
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
    const comeBack = () =>
      page.evaluate(
        "void document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))",
      );
    // The app never has two checks of its session at once, so after this answer none can notice the end early.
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
    await page.getByRole("link", { name: "Open Clanki" }).click();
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
      await page.evaluate(`(async () => {
        const icon = await (await fetch("/apple-touch-icon.png")).blob();
        const data = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(icon);
        });
        for (const src of ["/apple-touch-icon.png", data, URL.createObjectURL(icon)]) {
          await Object.assign(new Image(), { src }).decode();
        }
      })()`);
      const missing = await page.goto("/nope");
      await page.getByText("Page not found").waitFor();
      for (const headers of [response?.headers(), missing?.headers()]) {
        const policy = headers?.["content-security-policy"] ?? "";
        assert.match(policy, /script-src 'self' 'sha256-[^']+';/);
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
    await step("the app builds", () => finish(run(["build"], {})));
  }

  const listener = await startReportListener();
  // After the listener, which could otherwise get the same port and answer for the server.
  const port = await findFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const server = run([mode], {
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
    await step("the server starts with an empty data folder", () =>
      waitUntilItAnswers(server.child, origin),
    );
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
  }
}

/** In folders outside of the repository, where the package cannot find anything of it. */
async function smokePackage() {
  console.info("npx clanki");
  const app = join(home, "app");
  // Apart, so that the package does not get what pnpm installs.
  const runtime = join(home, "runtime");
  mkdirSync(app);
  mkdirSync(runtime);

  await step("the package builds", () => finish(run(["build:package"], {})));
  await step("the packed file installs in an empty folder", async () => {
    const npm = (...args: string[]) => finish(run(args, {}, { command: "npm", cwd: app }));
    await Promise.all([
      npm("pack", join(repository, "dist/npm")).then(() => {
        const file = readdirSync(app).find((name) => name.endsWith(".tgz"));
        assert.ok(file, "npm made no file");
        return npm("install", "--no-audit", "--no-fund", "--prefix", app, join(app, file));
      }),
      finish(run(["add", `node@runtime:${OLDEST_NODE}.0.0`], {}, { cwd: runtime })),
    ]);
  });

  const port = await findFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const clanki = (...args: string[]) =>
    run(
      args,
      {
        CLANKI_HOME: join(home, "package"),
        PORT: String(port),
        PATH: [join(runtime, "node_modules/.bin"), process.env.PATH].join(delimiter),
      },
      { command: join(app, "node_modules/.bin/clanki"), cwd: app },
    );
  const server = clanki("--no-open");
  try {
    await step(`it starts on Node ${OLDEST_NODE} with an empty data folder`, () =>
      waitUntilItAnswers(server.child, origin),
    );
    await step("it serves the page and its script", async () => {
      const page = await (await fetch(origin)).text();
      const script = /<script type="module"[^>]* src="([^"]+)"/.exec(page)?.[1];
      assert.ok(script, page);
      const { status, headers } = await fetch(new URL(script, origin));
      assert.equal(status, 200);
      assert.match(headers.get("content-type") ?? "", /javascript/);
    });
    await step("its link gives a session, which opens the API", async () => {
      const link = new URL(await readLink(clanki("link"))).hash.slice(1);
      const session = await fetch(`${origin}/api/session`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ link }),
      });
      assert.ok(session.ok, await session.text());
      const cookie = session.headers.getSetCookie().map((text) => text.split(";")[0]);
      const getEntities = async (headers: Record<string, string>) =>
        (await fetch(`${origin}/api/entities`, { headers })).status;
      assert.equal(await getEntities({ cookie: cookie.join("; ") }), 200);
      assert.equal(await getEntities({}), 401);
    });
    await step("it stops when asked", () => stop(server.child));
  } catch (error) {
    console.error(`\nServer output:\n${server.output}`);
    throw error;
  }
}

const requested = process.argv.slice(2);
const parts = PARTS.filter((part) => requested.length === 0 || requested.includes(part));
if (requested.length > parts.length) {
  console.error("Usage: pnpm smoke [dev] [start] [package]");
  process.exit(1);
}
try {
  for (const part of parts) {
    await (part === "package" ? smokePackage() : smoke(part));
  }
  console.info("Everything works.");
} catch (error) {
  console.error(error);
  process.exit(1);
}
