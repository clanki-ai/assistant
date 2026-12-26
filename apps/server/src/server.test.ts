import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  request as httpRequest,
  type IncomingHttpHeaders,
  type OutgoingHttpHeaders,
} from "node:http";
import { createServer } from "node:net";
import { join, relative } from "node:path";
import { promisify } from "node:util";

import { createClient } from "@libsql/client";
import { resolveConfig } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

// Inside the project, where the development server would serve it, and with a name
// that means something else when read as a glob.
const repository = join(import.meta.dirname, "../../..");
const project = join(repository, "apps/web");
const directory = mkdtempSync(join(project, "node_modules", ".clanki-[test]-(1)-"));
const children: ChildProcess[] = [];
const servers: Array<{ output: string }> = [];
/** Requests and commands without an answer yet, to explain a test that takes too long. */
const unfinished = new Set<{ name: string }>();
let port: number;
let origin: string;
let cookie: string;
let server: ReturnType<typeof startServer>;

function findFreePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" ? (address?.port ?? 0) : 0));
    });
  });
}

function startServer(serverPort: number) {
  const child = spawn(process.execPath, ["apps/server/bin/dev.ts"], {
    // The root, as `pnpm dev` does.
    cwd: repository,
    // Without the `NODE_PATH` of pnpm's launchers, with which any installed package is found.
    env: {
      PATH: process.env.PATH,
      PORT: String(serverPort),
      CLANKI_HOME: join(directory, "home"),
      DATA_DIR: join(directory, "data"),
      CLANKI_VITE_CACHE: join(directory, "node_modules/.vite"),
      // Set but blank, so that a developer's `.env` cannot change the outcome.
      HOST: "",
      PUBLIC_URL: "",
      TRUSTED_ORIGINS: "",
      PORTLESS_URL: "https://my-branch.clanki.localhost",
    },
  });
  children.push(child);

  const result = { child, output: "", exitCode: undefined as number | null | undefined };
  servers.push(result);
  child.stdout.on("data", (chunk: Buffer) => {
    result.output += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    result.output += chunk.toString();
  });
  child.on("exit", (code) => {
    result.exitCode = code;
  });
  return result;
}

type Answer = { status: number; body: string; cookies: string[]; headers: IncomingHttpHeaders };

async function track<T>(name: string, work: Promise<T>): Promise<T> {
  const entry = { name };
  unfinished.add(entry);
  try {
    return await work;
  } finally {
    unfinished.delete(entry);
  }
}

/** Sends the path and headers exactly as given, unlike `fetch`, which rewrites them. */
function send(
  method: string,
  path: string,
  { headers = {}, body }: { headers?: OutgoingHttpHeaders; body?: string } = {},
): Promise<Answer> {
  const answer = new Promise<Answer>((resolve, reject) => {
    httpRequest({ host: "127.0.0.1", port, method, path, headers }, (response) => {
      let text = "";
      response.on("data", (chunk: Buffer) => {
        text += chunk.toString();
      });
      response.on("end", () =>
        resolve({
          status: response.statusCode ?? 0,
          body: text,
          cookies: response.headers["set-cookie"] ?? [],
          headers: response.headers,
        }),
      );
    })
      .on("error", reject)
      .end(body);
  });
  return track(`${method} ${path}`, answer);
}

const encodePath = (path: string) =>
  path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");

async function waitUntilUp({ child }: ReturnType<typeof startServer>) {
  const isUp = vi.waitFor(
    async () => expect((await send("GET", "/api/entities")).status).toBe(401),
    { timeout: 30_000, interval: 100 },
  );
  const hasStopped = once(child, "exit").then(() => {
    throw new Error("The server stopped before it answered.");
  });
  await Promise.race([isUp, hasStopped]);
}

// oxlint-disable-next-line typescript/strict-void-return -- `execFile` has its own promise version
const run = promisify(execFile);

/** What `pnpm clanki link` prints while the server runs. */
async function getLink(): Promise<string> {
  const command = run(process.execPath, ["apps/server/scripts/clanki.ts", "link"], {
    cwd: repository,
    env: {
      PATH: process.env.PATH,
      CLANKI_HOME: join(directory, "home"),
      DATA_DIR: join(directory, "data"),
    },
  });
  const { stdout } = await track("clanki link", command);
  return stdout.trim();
}

const openSession = (link: string, headers: OutgoingHttpHeaders, app?: string) =>
  send("POST", "/api/session", {
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ link: new URL(link).hash.slice(1), app }),
  });

const readSecret = () => readFileSync(join(directory, "data/local-secret"), "utf8");

const toCookie = (cookies: string[]) => cookies.map((value) => value.split(";")[0]).join("; ");

const createEntity = (name: string, headers: OutgoingHttpHeaders) =>
  send("POST", "/api/entities", {
    headers: { cookie, "content-type": "text/plain", ...headers },
    body: JSON.stringify({ name }),
  });

// Starts the development server, which takes a while on a busy machine.
// oxlint-disable-next-line clanki/no-test-timeout-or-unreasoned-skip -- see above
beforeAll(async () => {
  port = await findFreePort();
  origin = `http://127.0.0.1:${port}`;
  server = startServer(port);
  await waitUntilUp(server);

  cookie = toCookie((await openSession(await getLink(), { origin })).cookies);
}, 40_000);

beforeEach(({ onTestFailed }) => {
  onTestFailed(() => {
    console.error(`Unfinished: ${[...unfinished].map(({ name }) => name).join(", ") || "nothing"}`);
    for (const [index, { output }] of servers.entries()) {
      console.error(`Output of server ${index + 1}:\n${output}`);
    }
  });
});

afterAll(() => {
  for (const child of children) {
    child.kill("SIGKILL");
  }
  rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
});

describe("server", () => {
  it.each([
    "/API/entities",
    "/%61pi/entities",
    "/%41PI/%65ntities",
    "//api/entities",
    "/api//entities",
    "/api/entities/",
    "/x/../API/entities",
    "/API/entities/user/rows",
    "/Api/Links",
  ])("does not serve %s without a session", async (path) => {
    const { status, body } = await send("GET", path, { headers: { accept: "application/json" } });

    expect([400, 401]).toContain(status);
    expect(body).not.toContain('"data"');
  });

  it("does not run chat without a session", async () => {
    expect((await send("POST", "/API/chat", { body: "{}" })).status).toBe(401);
  });

  it("refuses requests for a host it does not know", async () => {
    const headers = { cookie, host: `192.0.2.1:${port}` };

    expect((await send("GET", "/api/entities", { headers })).status).toBe(421);
    expect((await send("GET", "/connect", { headers })).status).toBe(421);
    const get = (host: string) => send("GET", "/api/session", { headers: { cookie, host } });
    expect((await get("other-branch.clanki.localhost")).status).toBe(421);
    expect((await get("my-branch.clanki.localhost")).status).toBe(401);
    expect((await send("GET", "/api/entities", { headers: { cookie } })).status).toBe(200);
  });

  it("opens a session on the address of the link, which works once", async () => {
    const link = await getLink();
    expect(link).toMatch(/^https:\/\/my-branch\.clanki\.localhost\/connect#/);
    const headers = { host: "my-branch.clanki.localhost" };

    const opened = await openSession(link, headers);
    expect(opened).toMatchObject({ status: 204, body: "" });
    expect(opened.cookies[0]).toMatch(/^__Host-clanki_session=.+; Secure$/);
    expect((await openSession(link, headers)).status).toBe(401);

    const signedIn = { ...headers, cookie: toCookie(opened.cookies) };
    expect((await send("GET", "/api/entities", { headers: signedIn })).status).toBe(200);
    expect((await send("DELETE", "/api/session", { headers: signedIn })).status).toBe(204);
    expect((await send("GET", "/api/entities", { headers: signedIn })).status).toBe(401);
  });

  it("leads the name localhost away, and gives it no session", async () => {
    // Browsers try [::1] first for that name, where another program can listen.
    const host = `localhost:${port}`;
    const page = await send("GET", "/connect?a=b", { headers: { host } });
    expect(page).toMatchObject({ status: 307, body: "", cookies: [] });
    expect(page.headers.location).toBe("https://my-branch.clanki.localhost/connect?a=b");

    const link = await getLink();
    expect(await openSession(link, { host })).toMatchObject({ status: 421, cookies: [] });
    expect((await openSession(link, {})).status).toBe(204);
  });

  it("lets no client save data of the user or a session", async () => {
    const answers = [
      await send("GET", "/api/entities", { headers: { cookie } }),
      await openSession(await getLink(), {}, "iPhone"),
    ];
    expect(answers[1]?.body).toContain('"token"');
    for (const { status, headers } of answers) {
      expect(status).toBe(200);
      expect(headers["cache-control"]).toBe("no-store");
    }
  });

  it("lets no other page show it in a frame", async () => {
    const { headers } = await send("GET", "/connect");
    expect(headers["x-frame-options"]).toBe("DENY");
  });

  it("creates links while the server writes, without either failing", async () => {
    const [links, rows] = await Promise.all([
      Promise.all(Array.from({ length: 4 }, getLink)),
      Promise.all(Array.from({ length: 20 }, (_, i) => createEntity(`busy_${i}`, {}))),
    ]);

    expect(rows.map(({ status }) => status)).toStrictEqual(Array.from({ length: 20 }, () => 201));
    const opened = await Promise.all(links.map((link) => openSession(link, {})));
    expect(opened.map(({ status }) => status)).toStrictEqual(Array.from({ length: 4 }, () => 204));
  });

  it("accepts writes from its own pages and from clients that are not browsers", async () => {
    const link = await getLink();
    expect((await openSession(link, { origin: "http://evil.example" })).body).toBe(
      "Untrusted origin",
    );
    expect((await createEntity("a", { origin: "http://localhost:1" })).status).toBe(403);
    expect((await createEntity("a", { origin: "null" })).status).toBe(403);
    expect((await createEntity("a", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await createEntity("a", { "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await createEntity("a", { origin })).status).toBe(201);
    expect((await createEntity("b", {})).status).toBe(201);
  });

  describe("in development", () => {
    const data = join(directory, "data");

    it("compiles the browser code", async () => {
      expect(await send("GET", "/src/routes/__root.tsx")).toMatchObject({ status: 200 });
    });

    it("answers with the error for browser code that does not compile", async () => {
      const file = join(directory, "broken.ts");
      writeFileSync(file, "const = 1;");

      const { status, body } = await send("GET", `/${encodePath(relative(project, file))}`);
      expect(status).toBe(500);
      expect(body).toContain("const = 1;");
    });

    it("lets no page of another local server read the source", async () => {
      const headers = { origin: "http://localhost:9999" };
      const answer = await send("GET", "/src/routes/__root.tsx", { headers });
      expect(answer.headers).not.toHaveProperty("access-control-allow-origin");
    });

    it.each(["", "?raw", "?url", "?import", "?import&raw", "?inline", "?url&inline"])(
      "does not serve private files with the query '%s'",
      async (query) => {
        const secret = readFileSync(join(data, "local-secret"), "utf8").trim();
        const paths = ["local-secret", "clanki.db", "clanki.db-wal"].flatMap((name) => [
          `/${encodePath(relative(project, join(data, name)))}`,
          `/@fs${encodePath(join(data, name))}`,
        ]);
        const signIn = join(directory, "home/providers/fake");
        mkdirSync(signIn, { recursive: true });
        writeFileSync(join(signIn, "auth.json"), "{}");
        paths.push(`/@fs${encodePath(join(signIn, "auth.json"))}`);

        for (const path of [...paths, `/@fs${encodePath(repository)}/.env.example`]) {
          const { status, body } = await send("GET", path + query);
          expect({ path, status }).toStrictEqual({ path, status: 403 });
          expect(body).not.toContain(secret);
        }
        // The same request for an ordinary file works, so the refusals above mean something.
        expect((await send("GET", `/package.json${query}`)).status).toBe(200);
      },
    );

    it("keeps refusing everything Vite refuses by default", async () => {
      const ours = await resolveConfig({ root: project, logLevel: "silent" }, "serve");
      const defaults = await resolveConfig({ configFile: false, logLevel: "silent" }, "serve");

      expect(ours.server.fs.deny).toStrictEqual(expect.arrayContaining(defaults.server.fs.deny));
    });
  });

  it("answers a failed look at the session like any error, and logs it without the session", async () => {
    const id = /[=]([\w-]{22})\./.exec(cookie)?.[1] ?? "";
    expect(id).not.toBe("");
    const database = createClient({ url: `file:${join(directory, "data/clanki.db")}` });
    await database.execute("ALTER TABLE sessions RENAME TO gone");
    const { status, body } = await send("GET", "/api/entities", { headers: { cookie } });
    await database.execute("ALTER TABLE gone RENAME TO sessions");
    database.close();

    expect(status).toBe(500);
    expect(JSON.parse(body)).toStrictEqual({
      error: { code: "internal_error", message: "An unexpected error occurred" },
    });
    await vi.waitFor(() => expect(server.output).toContain("no such table: sessions"));
    expect(server.output).not.toContain(id);
  });

  it("ends all access at once, and replaces the local secret", async () => {
    const other = toCookie((await openSession(await getLink(), {})).cookies);
    const third = toCookie((await openSession(await getLink(), {})).cookies);
    const before = readSecret();

    expect((await send("DELETE", "/api/sessions")).status).toBe(401);
    expect(readSecret()).toBe(before);
    expect((await send("DELETE", "/api/sessions", { headers: { cookie: other } })).status).toBe(
      204,
    );

    for (const ended of [cookie, other, third]) {
      const { status } = await send("GET", "/api/entities", { headers: { cookie: ended } });
      expect(status).toBe(401);
    }
    expect(readSecret()).not.toBe(before);
    cookie = toCookie((await openSession(await getLink(), {})).cookies);
  });

  // oxlint-disable-next-line clanki/no-test-timeout-or-unreasoned-skip -- starts the server twice more
  it("lets only one process use the data directory, until that process dies", async () => {
    const second = startServer(await findFreePort());
    await vi.waitFor(() => expect(second.exitCode).toBe(1), { timeout: 20_000 });
    expect(second.output).toContain("Another Clanki");
    expect((await send("GET", "/api/entities", { headers: { cookie } })).status).toBe(200);

    server.child.kill("SIGKILL");
    await vi.waitFor(() => expect(server.child.signalCode).toBe("SIGKILL"));
    // Another program could have taken the address of the link.
    await expect(getLink()).rejects.toThrow("Clanki is not running");
    await waitUntilUp(startServer(port));
    expect((await send("GET", "/api/entities", { headers: { cookie } })).status).toBe(200);
  }, 60_000);
});
