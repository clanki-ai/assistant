import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";

import { chromium, type Page } from "playwright-core";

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
const ACCOUNT = { email: "agent@local.test", password: "agent-password" };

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

/** Signals a command and everything it started. portless puts the server in a group of its own. */
function signal(child: ChildProcess, name: NodeJS.Signals) {
  const processes = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  const tree = new Set([child.pid]);
  for (const parent of tree) {
    for (const [pid, ppid] of processes) {
      if (ppid === parent) {
        tree.add(pid);
      }
    }
  }
  for (const pid of tree) {
    try {
      process.kill(pid ?? Number.NaN, name);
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
      CLAUDE_CONFIG_DIR: join(home, "claude"),
      PORTLESS: "0",
      PORTLESS_URL: "",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  running.add(child);

  const result = { child, output: "" };
  child.stdout.on("data", (chunk: Buffer) => (result.output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (result.output += chunk.toString()));
  child.on("error", (error) => (result.output += String(error)));
  child.on("close", () => running.delete(child));
  return result;
}

async function stop(child: ChildProcess) {
  assert.ok(running.has(child), "the server had stopped already");
  const closed = once(child, "close");
  signal(child, "SIGTERM");
  await Promise.race([closed, sleep(STOP_TIMEOUT_MS, undefined, { ref: false })]);
  assert.ok(!running.has(child), "the server did not stop when asked");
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

async function submitAccountForm(page: Page, name: string) {
  // Enabled once the page's scripts run. Before that, Vite may still reload the page and empty it.
  const button = page.getByRole("button", { name, disabled: false });
  await button.waitFor();
  await page.getByLabel("Email").fill(ACCOUNT.email);
  await page.getByLabel("Password").fill(ACCOUNT.password);
  await button.click();
  await page.waitForURL((url) => url.pathname === "/entities");
}

async function useApp(page: Page, origin: string, mode: Mode, problems: string[]) {
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(`${message.text()} (${message.location().url})`);
    }
  });

  // These share the session of the page, but do not show up in its console.
  const api = page.request;
  const post = async (path: string, data: unknown) => {
    const response = await api.post(path, { data });
    assert.ok(response.ok(), `POST ${path}: ${response.status()} ${await response.text()}`);
  };

  await step("signed out, /entities redirects to the login page", async () => {
    await page.goto("/entities");
    await page.waitForURL(`${origin}/login?redirect=%2Fentities`);
  });

  await step("the form creates the account", async () => {
    await submitAccountForm(page, "Create account");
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
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL((url) => url.pathname === "/login");
    assert.equal((await api.get("/api/entities")).status(), 401);
  });

  await step("the form signs in again", async () => {
    await page.goto("/login?redirect=%2Fentities");
    await submitAccountForm(page, "Sign in");
  });

  await step("signed in, the login page redirects into the app", async () => {
    await page.goto("/login?redirect=%2Fentities%3Fsettings%3Dintegrations");
    await page.waitForURL(`${origin}/entities?settings=integrations`);
  });

  await step("the settings say that there are no integrations", async () => {
    await page.getByText("There are no integrations to connect yet.").waitFor();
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
      // Sentry records in such a worker.
      await page.evaluate(`new Promise((resolve, reject) => {
        const worker = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"])));
        worker.onmessage = resolve;
        worker.onerror = reject;
      }).then(() => undefined)`);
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
      }
    });
  }

  await step("the browser console shows no errors", () => {
    assert.deepEqual(problems, []);
    return Promise.resolve();
  });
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
  const origin = `http://localhost:${port}`;
  // Vite allows one development server per checkout. This one runs next to a developer's own.
  const server = run(mode === "dev" ? ["dev", "--bypass-lock"] : ["start"], {
    PORT: String(port),
    DATA_DIR: join(home, mode),
  });
  const problems: string[] = [];
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await step("the server starts with an empty data folder", async () => {
      const deadline = Date.now() + STARTUP_TIMEOUT_MS;
      while (
        !(await fetch(`${origin}/login`).then(
          (r) => r.ok,
          () => false,
        ))
      ) {
        assert.ok(running.has(server.child), "the server stopped");
        assert.ok(Date.now() < deadline, "the server does not answer");
        await sleep(100);
      }
    });
    const page = await browser.newPage({ baseURL: origin });
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    await useApp(page, origin, mode, problems);
    await step("the server stops when asked", () => stop(server.child));
  } catch (error) {
    console.error(`\nServer output:\n${server.output}`);
    console.error(`Browser errors:\n${problems.join("\n")}\n`);
    throw error;
  } finally {
    await browser.close();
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
