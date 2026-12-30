import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { jobs, oneTimeLinks, sessions, spaceMembers, spaces } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";

import {
  createConnectToken,
  createOneTimeLink,
  getSessionFromRequest,
  signOutEverywhere,
} from "#/lib/auth/index.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { openTestSession } from "#/test/open-session.ts";

import { exchangeForSession } from "./exchange.ts";

const LOCAL = "http://127.0.0.1:3000";
const PUBLIC = "https://clanki.example";
const TUNNEL = "https://tunnel.example";
const SECRET = "the-local-secret";
const auth = { baseUrl: PUBLIC, trustedOrigins: [PUBLIC, LOCAL, TUNNEL] };

vi.stubEnv("CLANKI_HOME", "/nonexistent");

const database = setUpTestDatabase();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await createTestUser(database.db);
});
afterEach(async () => {
  await stopServices();
  vi.useRealTimers();
});

type Options = { origin?: string; headers?: Record<string, string> };

function send(body: unknown, { origin = LOCAL, headers = {} }: Options = {}) {
  const request = new Request(`${origin}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return runEffect(exchangeForSession(request, { auth, getLocalSecret: () => SECRET }));
}

async function exchange(body: unknown, options?: Options): Promise<string> {
  return (await send(body, options)).headers.get("set-cookie") ?? "";
}

async function createLink(): Promise<string> {
  return new URL((await runEffect(createOneTimeLink(PUBLIC))).href).hash.slice(1);
}

const toCookieHeader = (setCookie: string) => setCookie.replace(/;.*/, "");

function findSession(setCookie: string, origin = LOCAL) {
  const request = new Request(origin, { headers: { cookie: toCookieHeader(setCookie) } });
  return runEffect(getSessionFromRequest(request));
}

describe("one-time links", () => {
  it("open one session, also when used several times at once", async () => {
    const link = await createLink();
    const results = await Promise.allSettled([1, 2, 3].map(() => exchange({ link })));

    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    await expect(exchange({ link })).rejects.toMatchObject({ status: 401 });
    expect(await database.db.$count(sessions)).toBe(1);
  });

  it("stop working after 10 minutes", async () => {
    const link = await createLink();
    vi.setSystemTime(Date.now() + 10 * 60_000);

    await expect(exchange({ link })).rejects.toMatchObject({ status: 401 });
  });

  it("are not used up by a wrong guess", async () => {
    const link = await createLink();
    const wrong = `${link.slice(0, -1)}${link.endsWith("A") ? "B" : "A"}`;

    await expect(exchange({ link: wrong })).rejects.toMatchObject({ status: 401 });
    await expect(exchange({ link })).resolves.toContain("clanki_session");
  });
});

it("a new device of the owner is announced on their phones, a guest is not", async () => {
  await runEffect(openTestSession("app"));
  await database.db.update(sessions).set({ pushToken: "ExponentPushToken[phone]" });
  await database.db.insert(spaces).values({ id: "space", name: "Family" });
  await database.db.insert(spaceMembers).values({ id: "ada", spaceId: "space", name: "Ada" });

  const invite = await runEffect(createConnectToken({ relayDevice: "x", memberId: "ada" }));
  await send({ link: invite.token, app: "iPhone" });
  expect(await database.db.$count(jobs)).toBe(0);

  await send({ link: await createLink(), app: "a computer" });
  const [job, ...others] = await database.db.select().from(jobs);
  expect(job).toMatchObject({ type: "phone-notification" });
  expect(job?.payload).toContain('"about":"device"');
  expect(others).toStrictEqual([]);
});

describe("the phone app", () => {
  it("gets a token and no cookie, and leaves the session of a browser alone", async () => {
    const browser = await exchange({ link: await createLink() });
    const response = await send(
      { link: await createLink(), app: "iPhone" },
      { headers: { cookie: toCookieHeader(browser) } },
    );

    expect(response.headers.get("set-cookie")).toBeNull();
    const token = response.data?.token ?? "";
    const request = new Request(LOCAL, { headers: { authorization: `Bearer ${token}` } });
    expect(await runEffect(getSessionFromRequest(request))).toMatchObject({
      kind: "app",
      device: "iPhone",
    });
    expect(await findSession(browser)).not.toBeNull();
  });

  it.each<Record<string, string>>([{ origin: LOCAL }, { "sec-fetch-site": "same-origin" }])(
    "is not a browser that sends %j, which keeps its link",
    async (headers) => {
      const link = await createLink();

      await expect(send({ link, app: "iPhone" }, { headers })).rejects.toMatchObject({
        status: 403,
      });
      await expect(exchange({ link })).resolves.toContain("clanki_session");
    },
  );
});

describe("the local secret", () => {
  it("opens a desktop session", async () => {
    expect(await findSession(await exchange({ secret: SECRET }))).toMatchObject({
      kind: "desktop",
      userId: "user-1",
    });
    await expect(exchange({ secret: "wrong" })).rejects.toMatchObject({ status: 401 });
  });

  it.each<[string, Options]>([
    ["a page of this app", { headers: { origin: LOCAL } }],
    ["a browser", { headers: { "sec-fetch-site": "none" } }],
    ["an address that was only added as trusted", { origin: TUNNEL }],
    ["tailscale serve", { headers: { "x-forwarded-host": "127.0.0.1:3000" } }],
    ["a visitor that Tailscale names", { headers: { "tailscale-user-login": "ada@example.com" } }],
    ["a proxy that follows the standard", { headers: { forwarded: "for=192.0.2.1" } }],
    ["a proxy like nginx", { headers: { "x-real-ip": "192.0.2.1" } }],
    ["a proxy that only names itself", { headers: { via: "1.1 proxy" } }],
  ])("is refused from %s", async (_name, options) => {
    await expect(exchange({ secret: SECRET }, options)).rejects.toMatchObject({ status: 403 });
  });
});

it.each<[string, unknown, Options, number]>([
  ["a form", { secret: SECRET }, { headers: { "content-type": "text/plain" } }, 415],
  ["both credentials", { secret: SECRET, link: "a" }, {}, 400],
  ["an app that names itself", { link: "a", app: "My phone" }, {}, 400],
  ["the secret from the phone app", { secret: SECRET, app: "iPhone" }, {}, 400],
  ["broken JSON", "{", {}, 400],
  ["a large body", { link: "a".repeat(2_000) }, {}, 413],
])("refuses %s", async (_name, body, options, status) => {
  await expect(exchange(body, options)).rejects.toMatchObject({ status });
});

it("slows down after 10 failures in a minute, but never refuses what is correct", async () => {
  const link = await createLink();
  const attempts = await Promise.allSettled(
    Array.from({ length: 12 }, () => exchange({ link: "x" })),
  );
  expect(attempts).toMatchObject(
    [...Array.from({ length: 10 }, () => 401), 429, 429].map((status) => ({ reason: { status } })),
  );

  await expect(exchange({ link })).resolves.toBeTruthy();
  await expect(exchange({ secret: "x" })).rejects.toMatchObject({ status: 401 });
  await expect(exchange({ link })).rejects.toMatchObject({ status: 429 });
  vi.setSystemTime(Date.now() + 60_000);
  await expect(exchange({ link })).rejects.toMatchObject({ status: 401 });
});

describe("sessions", () => {
  it("replace the one the browser had", async () => {
    const first = await exchange({ link: await createLink() });
    const headers = { cookie: toCookieHeader(first) };
    const second = await exchange({ link: await createLink() }, { headers });

    expect(await findSession(first)).toBeNull();
    expect(await findSession(second)).toMatchObject({ kind: "browser" });
  });

  it("can all be ended at once, with the links that were not used yet", async () => {
    const cookies = [
      await exchange({ secret: SECRET }),
      await exchange({ link: await createLink() }),
    ];
    const link = await createLink();
    await runEffect(signOutEverywhere(new Request(LOCAL)));

    expect(await Promise.all(cookies.map((cookie) => findSession(cookie)))).toStrictEqual([
      null,
      null,
    ]);
    await expect(exchange({ link })).rejects.toMatchObject({ status: 401 });
  });

  it("get a cookie that scripts and other sites cannot use", async () => {
    const plain = await exchange({ link: await createLink() });
    expect(plain).toMatch(/^clanki_session_3000=.+; Path=\/; .*HttpOnly; SameSite=Lax$/);

    // Behind a proxy that ends HTTPS, the request itself says `http:`.
    const secure = await exchange(
      { link: await createLink() },
      { origin: "http://clanki.example" },
    );
    expect(secure).toMatch(/^__Host-clanki_session=.+; Path=\/; .*HttpOnly; SameSite=Lax; Secure$/);
    expect(await findSession(secure, PUBLIC)).not.toBeNull();
  });

  it("and links are stored without what opens them", async () => {
    const link = await createLink();
    const token = /[=]([^;]+)/.exec(await exchange({ link: await createLink() }))?.[1] ?? "";
    const stored = JSON.stringify([
      await database.db.select().from(oneTimeLinks),
      await database.db.select().from(sessions),
    ]);

    for (const secret of [link, token].map((text) => text.split(".")[1])) {
      expect(secret).toHaveLength(43);
      expect(stored).not.toContain(secret);
    }
  });
});
