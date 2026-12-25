import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request as httpRequest, type OutgoingHttpHeaders } from "node:http";
import { createServer } from "node:net";
import { join, relative } from "node:path";

import { resolveConfig } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

// Inside the project, where the development server would serve it, and with a name
// that means something else when read as a glob.
const project = join(import.meta.dirname, "..");
const repository = join(project, "../..");
const directory = mkdtempSync(join(project, "node_modules", ".ontology-[test]-(1)-"));
const children: ChildProcess[] = [];
let port: number;
let origin: string;
let cookie: string;

function findFreePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" ? (address?.port ?? 0) : 0));
    });
  });
}

function startServer(serverPort: number) {
  // Vite allows one development server per checkout. These run next to a developer's own.
  const command = ["node_modules/vite-plus/bin/vp", "dev", "apps/web", "--bypass-lock"];
  const child = spawn(process.execPath, command, {
    // The root, as `pnpm dev` does.
    cwd: repository,
    // Without the `NODE_PATH` of pnpm's launchers, with which any installed package is found.
    env: {
      PATH: process.env.PATH,
      PORT: String(serverPort),
      DATA_DIR: join(directory, "data"),
      // Set but blank, so that a developer's `.env` cannot change the outcome.
      HOST: "",
      BETTER_AUTH_URL: "",
      TRUSTED_ORIGINS: "",
      PORTLESS_URL: "https://my-branch.clanki.localhost",
      GMAIL_PUSH_VERIFICATION_TOKEN: "",
    },
  });
  children.push(child);

  const result = { child, output: "", exitCode: undefined as number | null | undefined };
  child.stdout.on("data", (chunk: Buffer) => (result.output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (result.output += chunk.toString()));
  child.on("exit", (code) => (result.exitCode = code));
  return result;
}

/** Sends the path and headers exactly as given, unlike `fetch`, which rewrites them. */
function send(
  method: string,
  path: string,
  { headers = {}, body }: { headers?: OutgoingHttpHeaders; body?: string } = {},
): Promise<{ status: number; body: string; cookies: string[]; location?: string }> {
  return new Promise((resolve, reject) => {
    httpRequest({ host: "127.0.0.1", port, method, path, headers }, (response) => {
      let text = "";
      response.on("data", (chunk: Buffer) => (text += chunk.toString()));
      response.on("end", () =>
        resolve({
          status: response.statusCode ?? 0,
          body: text,
          cookies: response.headers["set-cookie"] ?? [],
          location: response.headers.location,
        }),
      );
    })
      .on("error", reject)
      .end(body);
  });
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

const waitUntilUp = () =>
  vi.waitFor(async () => expect((await send("GET", "/api/entities")).status).toBe(401), {
    timeout: 30_000,
    interval: 100,
  });

const signUp = (from: string) =>
  send("POST", "/api/auth/sign-up/email", {
    headers: { "content-type": "application/json", origin: from },
    body: JSON.stringify({ name: "Ada", email: "ada@local.test", password: "correct-horse" }),
  });

const createEntity = (name: string, headers: OutgoingHttpHeaders) =>
  send("POST", "/api/entities", {
    headers: { cookie, "content-type": "text/plain", ...headers },
    body: JSON.stringify({ name }),
  });

beforeAll(async () => {
  port = await findFreePort();
  origin = `http://localhost:${port}`;
  startServer(port);
  await waitUntilUp();

  const response = await signUp(origin);
  cookie = response.cookies.map((value) => value.split(";")[0]).join("; ");
}, 40_000);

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

    expect([307, 308, 401]).toContain(status);
    expect(body).not.toContain('"data"');
  });

  it("does not run chat without a session", async () => {
    expect((await send("POST", "/API/chat", { body: "{}" })).status).toBe(401);
  });

  it("sends page visits without a session to the login page, whatever scheme a proxy uses", async () => {
    const page = await send("GET", "/entities?sort=name", { headers: { accept: "text/html" } });

    expect(page.status).toBe(302);
    expect(page.location).toBe("/login?redirect=%2Fentities%3Fsort%3Dname");
  });

  it("refuses requests for a host it does not know", async () => {
    // An address, because the development server itself already refuses unknown names.
    const headers = { cookie, host: `192.0.2.1:${port}` };

    expect((await send("GET", "/api/entities", { headers })).status).toBe(421);
    expect((await send("GET", "/login", { headers })).status).toBe(421);
    // Vite itself lets every `.localhost` name through.
    const get = (host: string) => send("GET", "/api/entities", { headers: { cookie, host } });
    expect((await get("other-branch.clanki.localhost")).status).toBe(421);
    expect((await get("my-branch.clanki.localhost")).status).toBe(200);
    expect((await send("GET", "/api/entities", { headers: { cookie } })).status).toBe(200);
  });

  it("accepts writes from its own pages and from clients that are not browsers", async () => {
    expect((await signUp("http://evil.example")).body).toBe("Untrusted origin");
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

    it.each(["", "?raw", "?url", "?import", "?import&raw", "?inline", "?url&inline"])(
      "does not serve private files with the query '%s'",
      async (query) => {
        const secret = readFileSync(join(data, "auth-secret"), "utf8").trim();
        const paths = ["auth-secret", "ontology.db", "ontology.db-wal"].flatMap((name) => [
          `/${encodePath(relative(project, join(data, name)))}`,
          `/@fs${encodePath(join(data, name))}`,
        ]);

        for (const path of [...paths, `/@fs${encodePath(repository)}/.env.example`]) {
          const { status, body } = await send("GET", path + query);
          expect({ path, status }).toEqual({ path, status: 403 });
          expect(body).not.toContain(secret);
        }
        // The same request for an ordinary file works, so the refusals above mean something.
        expect((await send("GET", `/package.json${query}`)).status).toBe(200);
      },
    );

    it("keeps refusing everything Vite refuses by default", async () => {
      const ours = await resolveConfig({ root: project, logLevel: "silent" }, "serve");
      const defaults = await resolveConfig({ configFile: false, logLevel: "silent" }, "serve");

      expect(ours.server.fs.deny).toEqual(expect.arrayContaining(defaults.server.fs.deny));
    });
  });

  it("refuses Gmail pushes while no verification token is configured", async () => {
    const body = JSON.stringify({
      message: { data: btoa(JSON.stringify({ emailAddress: "a@b.c", historyId: "1" })) },
    });

    for (const query of ["", "?token=", "?token=undefined"]) {
      const response = await send("POST", `/api/integrations/gmail/push${query}`, { body });
      expect(response.status).toBe(401);
    }
  });

  it("lets only one process use the data directory, until that process dies", async () => {
    const second = startServer(await findFreePort());
    await vi.waitFor(() => expect(second.exitCode).toBe(1), { timeout: 20_000 });
    expect(second.output).toContain("Clanki is already running");
    expect((await send("GET", "/api/entities", { headers: { cookie } })).status).toBe(200);

    children[0].kill("SIGKILL");
    await vi.waitFor(() => expect(children[0].signalCode).toBe("SIGKILL"));
    startServer(port);
    await waitUntilUp();
    expect((await send("GET", "/api/entities", { headers: { cookie } })).status).toBe(200);
  }, 60_000);
});
