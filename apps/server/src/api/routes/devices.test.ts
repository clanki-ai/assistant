import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { exchangeForSession } from "#/api/exchange.ts";
import { getTrustedOrigins, PhoneAddress } from "#/lib/phone-address.ts";
import { createSession } from "#/lib/auth/index.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { deviceSchema, pairingLinkSchema } from "@clanki/contracts/api/devices";
import { apiSuccessSchema } from "@clanki/contracts/api/schemas";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";

import { devicesRoute } from "./devices.ts";
import { deviceRoute } from "./devices/$id.ts";
import { pairingLinksRoute as linksRoute } from "./pairing-links.ts";
import { pairingLinkRoute as linkRoute } from "./pairing-links/$id.ts";

const PHONE = "https://mac.example.ts.net";
const SECRET = "the-local-secret";

const database = setUpTestDatabase();
let sender: Record<string, string> = {};
vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    getSessionFromRequest: () =>
      original.getSessionFromRequest(new Request("http://127.0.0.1:3000", { headers: sender })),
  };
});
const asBrowser = (token: string) => ({ cookie: `clanki_session_3000=${token}` });
const asApp = (token: string) => ({ authorization: `Bearer ${token}` });
vi.stubEnv("CLANKI_HOME", "/nonexistent");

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
const setPhoneAddress = (address: string | null) =>
  runEffect(
    PhoneAddress.useSync((phoneAddress) => {
      phoneAddress.current = address;
    }),
  );

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await createTestUser(database.db);
  await setPhoneAddress(PHONE);
  sender = asBrowser(await open({ secret: SECRET }));
});
afterEach(async () => {
  await stopServices();
  vi.useRealTimers();
});

it("a browser cannot connect devices", async () => {
  const link = await createLink();
  const phone = await open({ link: getToken((await createLink()).href) });

  sender = asBrowser(phone);
  const refused = [
    await callApi(linksRoute, "POST"),
    await callApi(linkRoute, "DELETE", { params: { id: link.id } }),
  ];
  expect(refused.map(({ status }) => status)).toStrictEqual([403, 403]);

  sender = {};
  expect((await callApi(linksRoute, "POST")).status).toBe(401);
  expect((await callApi(devicesRoute, "GET")).status).toBe(401);
});

describe("a pairing link", () => {
  it("has the address of Tailscale, never that of the request", async () => {
    expect(new URL((await createLink()).href).origin).toBe(PHONE);

    await setPhoneAddress(null);
    expect((await callApi(linksRoute, "POST")).status).toBe(409);
  });

  it("works once, for 10 minutes, and not after it was closed", async () => {
    const used = getToken((await createLink()).href);
    await open({ link: used });
    const closed = await createLink();
    await callApi(linkRoute, "DELETE", { params: { id: closed.id } });
    const old = await createLink();
    vi.setSystemTime(Date.now() + 10 * 60_000);

    for (const link of [used, getToken(closed.href), getToken(old.href)]) {
      await expect(open({ link })).rejects.toMatchObject({ status: 401 });
    }
  });
});

it("lists the devices, and removes phones but not the desktop app", async () => {
  const app = await runEffect(createSession("app", "iPhone"));
  const phone = await pair();
  const desktop = sender;
  const getStatus = async (headers: typeof sender) => {
    sender = headers;
    const { status } = await callApi(devicesRoute, "GET");
    sender = desktop;
    return status;
  };
  expect([await getStatus(asBrowser(phone)), await getStatus(asApp(app))]).toStrictEqual([
    200, 200,
  ]);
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
  expect([await getStatus(asBrowser(phone)), await getStatus(asApp(app))]).toStrictEqual([
    401, 401,
  ]);
  expect(await listDevices()).toHaveLength(1);
});
