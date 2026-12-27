import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Schema from "effect/Schema";
import { exportPKCS8, jwtVerify } from "jose";
import { beforeAll, expect, it, vi } from "vite-plus/test";

import {
  accountChallengeSchema,
  accountEmailSchema,
  accountPath,
  accountProofText,
  accountRequestSchema,
  CHALLENGE_PATH,
  type AccountAction,
} from "@clanki/contracts/connect/account";

import { createApp } from "./app.ts";
import { signInAs } from "./local.ts";

const { ORIGIN } = env;

const send = (
  path: string,
  { headers, ...init }: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } = {},
) =>
  exports.default.fetch(
    new Request(`${ORIGIN}${path}`, {
      redirect: "manual",
      ...init,
      headers: { "cf-connecting-ip": crypto.randomUUID(), ...headers },
    }),
  );

const read = async <T>(schema: Schema.Decoder<T>, response: Response) =>
  Schema.decodeUnknownSync(schema)(await response.json());

async function createServer() {
  const keys = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  if (!("privateKey" in keys)) {
    throw new Error("Expected a key pair");
  }
  const publicKey = await crypto.subtle.exportKey("raw", keys.publicKey);
  if (!(publicKey instanceof ArrayBuffer)) {
    throw new TypeError("Expected bytes");
  }
  const prove = async (action: AccountAction) => {
    const { nonce } = await read(
      accountChallengeSchema,
      await send(CHALLENGE_PATH, { method: "POST" }),
    );
    const text = new TextEncoder().encode(accountProofText(action, nonce));
    const signature = await crypto.subtle.sign("Ed25519", keys.privateKey, text);
    return {
      nonce,
      publicKey: Base64Url.encode(new Uint8Array(publicKey)),
      signature: Base64Url.encode(new Uint8Array(signature)),
    };
  };
  const ask = async (action: AccountAction) => sendProof(action, await prove(action));
  return {
    id: Base64Url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", publicKey))),
    prove,
    ask,
    request: async () => {
      const { url, code } = await read(accountRequestSchema, await ask("request"));
      return { path: new URL(url).pathname, code };
    },
    readEmail: async () => (await read(accountEmailSchema, await ask("email"))).email,
  };
}

const sendProof = (action: AccountAction, proof: object) =>
  send(accountPath(action), { method: "POST", body: JSON.stringify(proof) });

/** A browser in which someone signed in. */
async function signIn(email = `${crypto.randomUUID()}@example.com`) {
  const cookie = await signInAs(env, email);
  return {
    email,
    open: async (path: string) => (await send(path, { headers: { cookie } })).text(),
    submit: (path: string, fields: Record<string, string> = {}, origin = ORIGIN) =>
      send(path, {
        method: "POST",
        headers: { cookie, origin },
        body: new URLSearchParams(fields),
      }),
  };
}

const readCookies = ({ headers }: Response) =>
  headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

const hasServer = (id: string) => exports.Accounts.hasServer(id);

async function connect(user: Awaited<ReturnType<typeof signIn>>) {
  const server = await createServer();
  const { path } = await server.request();
  await user.submit(path, { replaces: "" });
  return server;
}

beforeAll(() => applyD1Migrations(env.DB, env.MIGRATIONS));

it("connects exactly the server that asked, once a signed-in user confirms", async () => {
  const user = await signIn();
  const [server, other] = [await createServer(), await createServer()];
  const { path, code } = await server.request();
  await other.request();

  expect(await (await send(path)).text()).toContain("Sign in to connect this computer");
  expect(await user.open(path)).toContain(code);
  expect(await hasServer(server.id)).toBe(false);

  const answer = await user.submit(path, { replaces: "" });
  expect(answer.headers.get("location")).toBe("/?connected");
  expect(await hasServer(server.id)).toBe(true);
  expect(await hasServer(other.id)).toBe(false);
  expect(await server.readEmail()).toBe(user.email);
  expect(await other.readEmail()).toBeNull();
  // A request works once.
  expect((await user.submit(path, { replaces: server.id })).status).toBe(404);
});

it("refuses proofs that are forged, replayed, or meant for something else", async () => {
  const [server, other] = [await createServer(), await createServer()];
  const proof = await server.prove("request");
  const { publicKey } = await other.prove("request");
  expect((await sendProof("request", { ...proof, publicKey })).status).toBe(403);
  // The try above used up the challenge.
  expect((await sendProof("request", proof)).status).toBe(403);
  expect((await sendProof("disconnect", await server.prove("request"))).status).toBe(403);

  const used = await server.prove("request");
  expect((await sendProof("request", used)).status).toBe(200);
  expect((await sendProof("request", used)).status).toBe(403);
});

it("does not connect a request that has expired or was replaced by a newer one", async () => {
  const user = await signIn();
  const server = await createServer();
  const { path: replaced } = await server.request();
  const { path } = await server.request();
  expect((await user.submit(replaced, { replaces: "" })).status).toBe(404);
  await env.DB.prepare("UPDATE request SET expires_at = 0 WHERE server_id = ?")
    .bind(server.id)
    .run();
  expect((await user.submit(path, { replaces: "" })).status).toBe(404);
  expect(await hasServer(server.id)).toBe(false);
});

it("replaces the first computer only after the page said so", async () => {
  const user = await signIn();
  const first = await connect(user);
  const second = await createServer();
  const { path } = await second.request();

  expect(await user.open(path)).toContain("Replace the other computer");
  expect((await user.submit(path, { replaces: "" })).headers.get("location")).toBe(path);
  expect(await hasServer(first.id)).toBe(true);

  await user.submit(path, { replaces: first.id });
  expect(await hasServer(first.id)).toBe(false);
  expect(await hasServer(second.id)).toBe(true);
});

it("takes no form from another site", async () => {
  const user = await signIn();
  const { path } = await (await createServer()).request();
  for (const form of [path, "/delete", "/disconnect", "/sign-out"]) {
    expect((await user.submit(form, {}, "https://evil.example")).status).toBe(403);
  }
});

it("disconnects the computer from both sides", async () => {
  const user = await signIn();
  const first = await connect(user);
  await user.submit("/disconnect");
  expect(await hasServer(first.id)).toBe(false);

  const second = await connect(user);
  expect((await second.ask("disconnect")).status).toBe(204);
  expect(await hasServer(second.id)).toBe(false);
});

it("closes the connections of a computer as soon as its account does not have it", async () => {
  const ended: string[] = [];
  const getByName = (id: string) => ({
    endAccount: async () => {
      expect(await hasServer(id)).toBe(false);
      ended.push(id);
    },
  });
  const app = createApp();
  const post = (path: string, headers: Record<string, string>, body: BodyInit) =>
    app(new Request(`${ORIGIN}${path}`, { method: "POST", headers, body }), {
      ...env,
      SERVERS: { getByName },
    });
  const cookie = await signInAs(env, `${crypto.randomUUID()}@example.com`);
  const submit = (path: string, replaces = "") =>
    post(path, { cookie, origin: ORIGIN }, new URLSearchParams({ replaces }));
  const connectNew = async (replaces?: string) => {
    const server = await createServer();
    await submit((await server.request()).path, replaces);
    return server;
  };

  const first = await connectNew();
  await submit((await first.request()).path, first.id);
  expect(ended).toStrictEqual([]);
  const second = await connectNew(first.id);
  expect(ended).toStrictEqual([first.id]);
  await submit("/disconnect");
  expect(ended).toStrictEqual([first.id, second.id]);
  const third = await connectNew();
  await post(accountPath("disconnect"), {}, JSON.stringify(await third.prove("disconnect")));
  expect(ended).toStrictEqual([first.id, second.id, third.id]);
  const fourth = await connectNew();
  await submit("/delete");
  expect(ended).toStrictEqual([first.id, second.id, third.id, fourth.id]);
});

it("deletes everything with the account", async () => {
  const user = await signIn();
  const server = await connect(user);
  await user.submit("/delete");
  expect(await hasServer(server.id)).toBe(false);
  expect(await user.open("/")).toContain("Sign in to your account");
  const left = await env.DB.prepare(
    `SELECT (SELECT count(*) FROM "user" WHERE email = ?1)
       + (SELECT count(*) FROM session WHERE userId NOT IN (SELECT id FROM "user"))
       + (SELECT count(*) FROM server WHERE server_id = ?2) AS count`,
  )
    .bind(user.email, server.id)
    .first("count");
  expect(left).toBe(0);
});

it("has no local sign-in and offers no provider without its secrets when deployed", async () => {
  const page = await (await send("/")).text();
  expect(page).toContain("Signing in is not possible yet");
  for (const id of ["local", "apple", "google"]) {
    const answer = await send(`/sign-in/${id}`, {
      method: "POST",
      headers: { origin: ORIGIN },
      body: new URLSearchParams({ next: "/" }),
    });
    expect(answer.status).toBe(404);
    expect(answer.headers.has("set-cookie")).toBe(false);
  }
  expect((await send("/api/auth/get-session")).status).toBe(404);
});

const encodePart = (value: object) => Base64Url.encode(JSON.stringify(value));

it("signs in with Google, and keeps nothing but the email address", async () => {
  const google = { ...env, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" };
  const app = createApp();
  const { path } = await (await createServer()).request();
  const started = await app(
    new Request(`${ORIGIN}/sign-in/google`, {
      method: "POST",
      headers: { origin: ORIGIN },
      body: new URLSearchParams({ next: path }),
    }),
    google,
  );
  const { origin, searchParams } = new URL(started.headers.get("location") ?? "");
  expect(origin).toBe("https://accounts.google.com");
  expect(searchParams.get("scope")).toBe("openid email");
  const redirectUri = `${ORIGIN}/api/auth/callback/google`;
  expect(searchParams.get("redirect_uri")).toBe(redirectUri);

  const email = "grace@example.com";
  const claims = {
    sub: "1",
    email,
    email_verified: true,
    name: "Grace",
    picture: "https://x.test",
  };
  const answer = {
    access_token: "secret",
    refresh_token: "secret",
    id_token: `${encodePart({ alg: "RS256" })}.${encodePart(claims)}.x`,
  };
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(answer)));
  const query = new URLSearchParams({ code: "code", state: searchParams.get("state") ?? "" });
  const cookie = readCookies(started);
  const finished = await app(
    new Request(`${redirectUri}?${query.toString()}`, { headers: { cookie } }),
    google,
  );
  vi.unstubAllGlobals();

  expect(finished.headers.get("location")).toBe(`${ORIGIN}${path}`);
  const page = await app(
    new Request(`${ORIGIN}/`, { headers: { cookie: readCookies(finished) } }),
    google,
  );
  expect(await page.text()).toContain(email);
  const user = await env.DB.prepare(`SELECT * FROM "user" WHERE email = ?`).bind(email).first();
  expect(user).toMatchObject({ email, name: "" });
  const account = await env.DB.prepare("SELECT * FROM account WHERE userId = ?")
    .bind(user?.id)
    .first();
  expect(JSON.stringify([user, account])).not.toMatch(/secret|Grace|x\.test/);
});

it("sends Apple a secret that it signed itself, and takes the form that Apple answers with", async () => {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  if (!("privateKey" in keys)) {
    throw new Error("Expected a key pair");
  }
  const apple = {
    ...env,
    APPLE_CLIENT_ID: "ai.clanki.account",
    APPLE_TEAM_ID: "TEAM",
    APPLE_KEY_ID: "KEY",
    APPLE_PRIVATE_KEY: await exportPKCS8(keys.privateKey),
  };
  const app = createApp();
  const started = await app(
    new Request(`${ORIGIN}/sign-in/apple`, {
      method: "POST",
      headers: { origin: ORIGIN },
      body: new URLSearchParams({ next: "/" }),
    }),
    apple,
  );
  const { searchParams } = new URL(started.headers.get("location") ?? "");
  expect(searchParams.get("scope")).toBe("email");

  // Without the cookies, because browsers do not send them with a form of another site.
  const answered = await app(
    new Request(searchParams.get("redirect_uri") ?? "", {
      method: "POST",
      headers: { origin: "https://appleid.apple.com" },
      body: new URLSearchParams({ code: "code", state: searchParams.get("state") ?? "" }),
    }),
    apple,
  );
  const sent = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({})));
  vi.stubGlobal("fetch", sent);
  await app(
    new Request(answered.headers.get("location") ?? "", {
      headers: { cookie: readCookies(started) },
    }),
    apple,
  );
  vi.unstubAllGlobals();
  const [address, init] = sent.mock.calls[0] ?? [];
  const secret = new Request(address ?? "", init);
  const { payload } = await jwtVerify(
    new URLSearchParams(await secret.text()).get("client_secret") ?? "",
    keys.publicKey,
    { audience: "https://appleid.apple.com" },
  );
  expect(payload).toMatchObject({ iss: "TEAM", sub: "ai.clanki.account" });
});

it("lets iOS give the sign-in of an MCP server to our apps, and never answers it itself", async () => {
  const links = await send("/.well-known/apple-app-site-association");
  expect(links.status).toBe(200);
  expect(links.headers.get("content-type")).toBe("application/json");
  expect(await links.json()).toStrictEqual({
    webcredentials: { apps: ["R85JMPW7PW.ai.clanki.app", "R85JMPW7PW.ai.clanki.app.dev"] },
  });

  expect((await send("/mcp-sign-in?state=a&code=one-time")).status).toBe(404);
});
