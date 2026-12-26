import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { exchangeForSession } from "#/lib/auth/exchange.ts";
import {
  getPhoneAddress,
  getTrustedOrigins,
  loadPhoneAddress,
  savePhoneAddress,
} from "#/lib/auth/phone-address.ts";
import { createSession, findSession } from "#/lib/auth/sessions.ts";
import { rejectUntrustedRequest } from "#/lib/request-guard.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { deviceSchema, pairingLinkSchema } from "@clanki/contracts/api/devices";
import { apiSuccessSchema } from "@clanki/contracts/api/schemas";
import { createTestUser, openTestDatabase } from "@clanki/db/testing";

import { devicesRoute } from "./devices.ts";
import { deviceRoute } from "./devices/$id.ts";
import { pairingLinksRoute as linksRoute } from "./pairing-links.ts";
import { pairingLinkRoute as linkRoute } from "./pairing-links/$id.ts";
import { phoneAddressRoute as addressRoute } from "./phone-address.ts";

const PHONE = "https://mac.example.ts.net";
const SECRET = "the-local-secret";

let database: Awaited<ReturnType<typeof openTestDatabase>>;
/** Of whoever makes the next call. */
let token = "";
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => findSession(token, "cookie"),
}));
vi.stubEnv("CLANKI_HOME", "/nonexistent");

/** Opens a session, the way the desktop app and a phone do, and returns its token. */
async function open(credential: { secret: string } | { link: string }): Promise<string> {
  const isPhone = "link" in credential;
  const request = new Request(`${isPhone ? PHONE : "http://127.0.0.1:3000"}/api/session`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(isPhone ? { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2)" } : {}),
    },
    body: JSON.stringify(credential),
  });
  const response = await runEffect(
    exchangeForSession(request, {
      auth: {
        baseUrl: "http://127.0.0.1:3000",
        trustedOrigins: await runEffect(getTrustedOrigins),
      },
      getLocalSecret: () => SECRET,
    }),
  );
  return /[=]([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1] ?? "";
}

async function readData<T>(response: Response, schema: Schema.Codec<T, unknown>): Promise<T> {
  return Schema.decodeUnknownSync(apiSuccessSchema(schema))(await response.json()).data;
}
const createLink = async () => readData(await callApi(linksRoute, "POST"), pairingLinkSchema);
const getToken = (href: string) => new URL(href).hash.slice(1);
const pair = async () => open({ link: getToken((await createLink()).href) });
const listDevices = async () =>
  readData(await callApi(devicesRoute, "GET"), Schema.Array(deviceSchema));
const saveAddress = (address: unknown) => callApi(addressRoute, "PUT", { body: { address } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  database = await openTestDatabase();
  await createTestUser(database.db);
  await runEffect(savePhoneAddress(PHONE));
  token = await open({ secret: SECRET });
});
afterEach(async () => {
  await stopServices();
  vi.useRealTimers();
  database.dispose();
});

it("only the desktop app connects phones and changes their address", async () => {
  const link = await createLink();
  const phone = await open({ link: getToken((await createLink()).href) });

  token = phone;
  const refused = [
    await callApi(linksRoute, "POST"),
    await callApi(linkRoute, "DELETE", { params: { id: link.id } }),
    await saveAddress("https://other.example.ts.net"),
    await saveAddress(null),
  ];
  expect(refused.map(({ status }) => status)).toStrictEqual([403, 403, 403, 403]);
  expect(await runEffect(getPhoneAddress)).toBe(PHONE);
  expect((await callApi(addressRoute, "GET")).status).toBe(200);

  token = "";
  expect((await callApi(linksRoute, "POST")).status).toBe(401);
  expect((await callApi(devicesRoute, "GET")).status).toBe(401);
});

describe("a pairing link", () => {
  it("has the address for phones, never that of the request", async () => {
    expect(new URL((await createLink()).href).origin).toBe(PHONE);

    await runEffect(savePhoneAddress(null));
    expect((await callApi(linksRoute, "POST")).status).toBe(409);
  });

  it("works once, for 2 minutes, and not after it was closed", async () => {
    const used = getToken((await createLink()).href);
    await open({ link: used });
    const closed = await createLink();
    await callApi(linkRoute, "DELETE", { params: { id: closed.id } });
    const old = await createLink();
    vi.setSystemTime(Date.now() + 2 * 60_000);

    for (const link of [used, getToken(closed.href), getToken(old.href)]) {
      await expect(open({ link })).rejects.toMatchObject({ status: 401 });
    }
  });
});

it("lists the devices, and removes phones but not the desktop app", async () => {
  const app = await runEffect(createSession("app", "iPhone"));
  const phone = await pair();
  const devices = await listDevices();
  expect(devices.map(({ kind, device, isCurrent }) => ({ kind, device, isCurrent }))).toStrictEqual(
    expect.arrayContaining([
      { kind: "browser", device: "iPhone", isCurrent: false },
      { kind: "app", device: "Clanki app on iPhone", isCurrent: false },
      { kind: "desktop", device: null, isCurrent: true },
    ]),
  );

  const remove = async (kind: string) =>
    (
      await callApi(deviceRoute, "DELETE", {
        params: { id: devices.find((device) => device.kind === kind)?.id ?? "" },
      })
    ).status;
  expect(await remove("desktop")).toBe(404);
  expect(await remove("browser")).toBe(200);
  expect(await remove("app")).toBe(200);
  expect(await runEffect(findSession(phone, "cookie"))).toBeNull();
  expect(await runEffect(findSession(app, "bearer"))).toBeNull();
  expect(await listDevices()).toHaveLength(1);
});

describe("the address for phones", () => {
  it.each([
    [" https://Mac.example.ts.net/chats?a=1 ", PHONE],
    ["mac.example.ts.net", PHONE],
    ["https://mac.example.ts.net:8443", `${PHONE}:8443`],
  ])("%j is saved as %s", async (text, address) => {
    expect((await saveAddress(text)).status).toBe(200);
    expect(await runEffect(getPhoneAddress)).toBe(address);
  });

  it.each([
    "http://mac.example.ts.net",
    "127.0.0.1",
    "https://127.1:3000",
    "https://[::1]",
    "https://localhost",
    "https://a.localhost",
    "https://mac",
    "javascript://mac.example.ts.net",
    "",
  ])("cannot be %j", async (text) => {
    expect((await saveAddress(text)).status).toBe(400);
    expect(await runEffect(getPhoneAddress)).toBe(PHONE);
  });

  it("is trusted at once, until it is removed, and after a restart", async () => {
    const isRefused = async () => {
      const headers = { origin: PHONE };
      const request = new Request(`${PHONE}/api/session`, { method: "POST", headers });
      return rejectUntrustedRequest(request, await runEffect(getTrustedOrigins)) !== null;
    };
    expect(await isRefused()).toBe(false);
    await saveAddress(null);
    expect(await isRefused()).toBe(true);

    await saveAddress(PHONE);
    await runEffect(loadPhoneAddress);
    expect(await isRefused()).toBe(false);
  });
});
