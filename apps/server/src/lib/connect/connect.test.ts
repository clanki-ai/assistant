import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as Schema from "effect/Schema";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { openTunnel, type Tunnel } from "@clanki/connect/app";
import { parsePublicKey } from "@clanki/connect/keys";
import { apiSuccessSchema } from "@clanki/contracts/api/schemas";
import { accountProofSchema } from "@clanki/contracts/connect/account";
import { readProof } from "@clanki/contracts/connect/proof";
import {
  closeCodes,
  joinFrame,
  serverMessageSchema,
  splitFrame,
  type RelayMessage,
} from "@clanki/contracts/connect/relay";
import { parseOrNull } from "@clanki/contracts/parse";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { oneTimeLinks } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";

import { deleteDeviceSession, getSessionFromRequest } from "#/lib/auth/index.ts";
import { TUNNEL_ORIGIN } from "#/lib/auth-policy.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { findInviteNeed } from "#/lib/spaces/members.ts";
import { answerDevice } from "#/server.ts";
import { openTestSession } from "#/test/open-session.ts";

import { readAccountEmail } from "./account.ts";
import { createConnectLink } from "./link.ts";
import {
  disconnectFromAccount,
  getConnectState,
  signInToConnect,
  startConnect,
  switchConnect,
} from "./service.ts";

vi.mock(import("#/lib/runtime.ts"), () => ({
  startRuntime: () => Promise.resolve(),
  stopRuntime: () => Promise.resolve(),
}));
vi.mock(import("@clanki/db/changes"), { spy: true });
const directory = mkdtempSync(join(tmpdir(), "clanki-connect-"));
vi.stubEnv("CLANKI_HOME", directory);
afterAll(() => rmSync(directory, { recursive: true, force: true }));

const messageSchema = Schema.fromJsonString(serverMessageSchema);
let sockets: FakeSocket[] = [];
/** How much time `eventually()` let pass. */
let passedMs = 0;

/** The relay at the other end of the connection that the server opens. */
class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  readyState = FakeSocket.OPEN;
  readonly bufferedAmount = 0;
  devices: readonly string[] | null = null;
  phone: Tunnel | null = null;
  readonly url: string;
  readonly openedAt = passedMs;

  constructor(url: string) {
    super();
    this.url = url;
    sockets.push(this);
  }

  send(data: string | Uint8Array) {
    if (typeof data !== "string") {
      this.phone?.receive(splitFrame(data)?.data ?? new Uint8Array());
      return;
    }
    const message = parseOrNull(messageSchema, data);
    if (message?.type === "devices") {
      this.devices = message.devices;
    }
  }

  close(code = 1000) {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent("close", { code }));
  }

  say(message: RelayMessage) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }

  connectPhone(link: URL) {
    const [device = ""] = this.devices ?? [];
    this.say({ type: "open", connection: 1, device });
    const phone = openTunnel({
      serverKey: parsePublicKey(link.searchParams.get("key") ?? "") ?? new Uint8Array(),
      send: (message) => {
        const { buffer: data } = joinFrame(1, message);
        queueMicrotask(() => {
          this.dispatchEvent(new MessageEvent("message", { data }));
        });
      },
      close: () => {},
    });
    this.phone = phone;
    return phone;
  }
}

const database = setUpTestDatabase();
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.stubGlobal("WebSocket", FakeSocket);
  sockets = [];
  await createTestUser(database.db);
  await runEffect(startConnect(answerDevice));
});
afterEach(async () => {
  await stopServices();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Lets time pass, because the server looks for changes every second. */
const eventually = <T>(check: () => T) =>
  vi.waitFor(
    () => {
      passedMs += 500;
      vi.advanceTimersByTime(500);
      return check();
    },
    { interval: 2 },
  );

async function findSocket(count: number) {
  await eventually(() => expect(sockets).toHaveLength(count));
  const socket = sockets.at(-1);
  if (!socket) {
    throw new Error("The server did not connect");
  }
  return socket;
}

/** Of the last connection, once the server has proven who it is. */
async function connectServer(count = 1) {
  const socket = await findSocket(count);
  socket.say({ type: "challenge", nonce: "n".repeat(43) });
  await eventually(() => expect(socket.devices).not.toBeNull());
  return socket;
}

async function setUpPhone() {
  await runEffect(switchConnect(true));
  const link = new URL((await runEffect(createConnectLink)).href);
  const socket = await connectServer();
  const phone = socket.connectPhone(link);
  const [, id = "", secret = ""] = link.hash.slice(1).split(".");
  const signIn = (credential: object, headers: Record<string, string> = {}) =>
    phone.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(credential),
    });
  return { socket, phone, token: `${id}.${secret}`, signIn };
}

async function pair({ signIn, token }: Awaited<ReturnType<typeof setUpPhone>>) {
  const answer = await signIn({ link: token, app: "iPhone" });
  const schema = Schema.fromJsonString(apiSuccessSchema(Schema.Struct({ token: Schema.String })));
  const bearer = Schema.decodeUnknownSync(schema)(await answer.text()).data.token;
  const headers = { authorization: `Bearer ${bearer}` };
  const session = await runEffect(getSessionFromRequest(new Request(TUNNEL_ORIGIN, { headers })));
  return { bearer, session };
}

it("connects to the relay only while the switch is on", async () => {
  vi.advanceTimersByTime(60_000);
  expect(sockets).toHaveLength(0);

  await runEffect(switchConnect(true));
  const socket = await connectServer();
  expect(socket.url).toMatch(/^wss:\/\/connect\.clanki\.ai\/server\/[\w-]{43}$/);
  expect(await runEffect(getConnectState)).toMatchObject({ isOn: true, isConnected: true });

  await runEffect(switchConnect(false));
  expect(socket.readyState).not.toBe(FakeSocket.OPEN);
  expect(await runEffect(getConnectState)).toMatchObject({ isOn: false, isConnected: false });
  vi.advanceTimersByTime(120_000);
  expect(sockets).toHaveLength(1);
});

const countChanges = () =>
  vi.mocked(announce).mock.calls.filter(([changed]) => changed.includes(topics.connect)).length;

it("tells open apps when the relay is reached or lost, and not each time that it is asked", async () => {
  await runEffect(switchConnect(true));
  vi.mocked(announce).mockClear();
  const socket = await connectServer();
  const lookAgain = async () => {
    socket.devices = null;
    await runEffect(createConnectLink);
    await eventually(() => expect(socket.devices).not.toBeNull());
  };
  await lookAgain();
  await lookAgain();
  expect(countChanges()).toBe(1);

  socket.close();
  await findSocket(2);
  expect(countChanges()).toBe(2);
});

const challenge = {
  type: "challenge",
  nonce: "n".repeat(43),
  terms: { needsAccount: true },
} as const;

/** The account service, which notes what the server proved that it wants. */
function fakeAccounts() {
  const asked: string[] = [];
  const nonce = "m".repeat(43);
  const request = { url: "https://account.test/connect/1", code: "ABC-DEF" };
  const answers: Record<string, unknown> = {
    request: { ...request, expiresAt: "2100-01-01T00:00:00.000Z" },
    email: { email: "ada@example.com" },
  };
  vi.stubGlobal("fetch", async (url: string, { body }: { body?: string }) => {
    const action = url.replace("https://account.clanki.ai/api/server/", "");
    if (action === "challenge") {
      return Response.json({ nonce });
    }
    const proof = Schema.decodeUnknownSync(Schema.fromJsonString(accountProofSchema))(body);
    const serverId = await readProof(proof, `clanki-account-${action}-v1${nonce}`);
    asked.push(`${action} ${serverId}`);
    return Response.json(answers[action] ?? null);
  });
  return { asked, request };
}

it("asks for a sign-in when the relay requires an account, and notices when it is confirmed", async () => {
  const { asked, request } = fakeAccounts();
  await runEffect(switchConnect(true));
  const refused = await findSocket(1);
  const serverId = refused.url.split("/").at(-1);
  refused.say(challenge);
  refused.close(closeCodes.noAccount);
  expect(await runEffect(getConnectState)).toStrictEqual({
    isOn: true,
    isConnected: false,
    account: "missing",
    signIn: null,
  });
  expect(await runEffect(findInviteNeed)).toBe("sign-in-to-connect");

  expect(await runEffect(signInToConnect)).toMatchObject({ account: "missing", signIn: request });
  const waiting = await findSocket(2);
  waiting.say(challenge);
  waiting.close(closeCodes.noAccount);
  const accepted = await findSocket(3);
  expect(accepted.openedAt - waiting.openedAt).toBeLessThanOrEqual(4_000);
  accepted.say(challenge);
  accepted.say({ type: "accepted" });
  await eventually(() => expect(accepted.devices).not.toBeNull());
  const connected = { isConnected: true, account: "connected", signIn: null };
  expect(await runEffect(getConnectState)).toMatchObject(connected);
  expect(await runEffect(readAccountEmail)).toStrictEqual({ email: "ada@example.com" });

  await runEffect(disconnectFromAccount);
  expect(accepted.readyState).not.toBe(FakeSocket.OPEN);
  expect(await runEffect(getConnectState)).toMatchObject({ account: "missing" });
  // With Connect off, nothing asks for an account, whatever the relay said last.
  await runEffect(switchConnect(false));
  expect(await runEffect(disconnectFromAccount)).toMatchObject({ isOn: false, account: null });
  expect(asked).toStrictEqual([
    `request ${serverId}`,
    `email ${serverId}`,
    `disconnect ${serverId}`,
    `disconnect ${serverId}`,
  ]);
});

it("tells open apps when a sign-in that nobody confirmed has expired", async () => {
  fakeAccounts();
  await runEffect(switchConnect(true));
  await runEffect(signInToConnect);
  vi.setSystemTime("2100-01-01T00:00:01.000Z");
  vi.mocked(announce).mockClear();
  (await findSocket(2)).close();
  await eventually(() => expect(announce).toHaveBeenCalledExactlyOnceWith([topics.connect]));
  expect(await runEffect(getConnectState)).toMatchObject({ signIn: null });
});

it("keeps to 6 devices", async () => {
  await runEffect(switchConnect(true));
  for (const days of [1, 2, 3, 4, 5, 6, 7]) {
    const expiresAt = new Date(`2100-01-0${days}`);
    await database.db.insert(oneTimeLinks).values({
      id: `${days}`,
      secretHash: "x",
      expiresAt,
      relayDevice: `${days}`.repeat(43),
    });
  }
  const socket = await findSocket(1);
  socket.say(challenge);
  socket.say({ type: "accepted" });
  await eventually(() =>
    expect(socket.devices).toStrictEqual([7, 6, 5, 4, 3, 2].map((day) => `${day}`.repeat(43))),
  );
  await expect(runEffect(createConnectLink)).rejects.toThrow("Connect allows 6 devices");
});

it("connects again when the relay stays silent", async () => {
  await runEffect(switchConnect(true));
  await connectServer();
  // At once, because `eventually()` takes so many small steps for this that a slow computer runs out of time.
  await vi.advanceTimersByTimeAsync(30_000);
  await eventually(() => expect(sockets).toHaveLength(2));
});

it("waits longer each time that the relay closes a new connection", async () => {
  await runEffect(switchConnect(true));
  for (const count of [1, 2, 3]) {
    (await connectServer(count)).close();
  }
  await eventually(() => expect(sockets).toHaveLength(4));
  const [third, fourth] = sockets.slice(2).map(({ openedAt }) => openedAt);
  expect((fourth ?? 0) - (third ?? 0)).toBeGreaterThanOrEqual(4_000);
});

it("tries at once when the switch is turned on again, instead of after a long wait", async () => {
  await runEffect(switchConnect(true));
  for (const count of [1, 2, 3, 4]) {
    (await connectServer(count)).close();
  }
  const asked = passedMs;
  await runEffect(switchConnect(true));
  const socket = await connectServer(5);
  expect(socket.openedAt - asked).toBeLessThanOrEqual(1_000);

  // It stays connected when it already is.
  await runEffect(switchConnect(true));
  expect(socket.readyState).toBe(FakeSocket.OPEN);
});

it("opens a session of kind app, and no other", async () => {
  const phone = await setUpPhone();
  expect((await phone.signIn({ link: phone.token })).status).toBe(403);
  const secret = await phone.signIn({ secret: "x" }, { host: "127.0.0.1:3000" });
  expect(secret.status).toBe(403);

  const { bearer, session } = await pair(phone);
  expect(session).toMatchObject({ kind: "app", device: "iPhone" });
  const headers = { authorization: `Bearer ${bearer}`, host: "192.0.2.1" };
  expect((await phone.phone.request("/api/entities", { headers })).status).toBe(200);
});

it("lets the cookie of a browser or the desktop app do nothing", async () => {
  const { phone } = await setUpPhone();
  const token = await runEffect(openTestSession("desktop"));
  const cookie = `__Host-clanki_session=${token}; clanki_session_3000=${token}`;
  expect((await phone.request("/api/entities", { headers: { cookie } })).status).toBe(401);
});

it("counts wrong links by device, whatever address it claims", async () => {
  const { signIn } = await setUpPhone();
  const statuses: number[] = [];
  for (let index = 0; index < 11; index += 1) {
    const headers = { "x-clanki-client-ip": `192.0.2.${index}` };
    statuses.push((await signIn({ link: "x", app: "iPhone" }, headers)).status);
  }
  expect(statuses).toStrictEqual([...Array.from({ length: 10 }, () => 401), 429]);
});

it("allows an unused link at the relay for 10 minutes, and a paired device until its session ends", async () => {
  const phone = await setUpPhone();
  const { devices } = phone.socket;
  expect(devices).toHaveLength(1);
  const { session } = await pair(phone);
  await runEffect(createConnectLink);
  await eventually(() => expect(phone.socket.devices).toHaveLength(2));
  vi.setSystemTime(Date.now() + 10 * 60_000);
  await eventually(() => expect(phone.socket.devices).toStrictEqual(devices));

  await runEffect(deleteDeviceSession(session?.id ?? ""));
  await eventually(() => expect(phone.socket.devices).toStrictEqual([]));
});

it("takes away a device whose session ended while the relay was gone", async () => {
  const phone = await setUpPhone();
  const { session } = await pair(phone);
  phone.socket.close();
  await runEffect(deleteDeviceSession(session?.id ?? ""));

  expect((await connectServer(2)).devices).toStrictEqual([]);
});
