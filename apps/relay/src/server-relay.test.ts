import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Schema from "effect/Schema";
import { afterEach, expect, it, vi } from "vite-plus/test";

import {
  closeCodes,
  devicePath,
  joinFrame,
  MAX_DATA_BYTES,
  MAX_DEVICES,
  PING,
  PONG,
  proofText,
  relayMessageSchema,
  serverPath,
  SUBPROTOCOL,
  type ServerMessage,
} from "@clanki/contracts/connect/relay";

const parseMessage = Schema.decodeUnknownSync(Schema.fromJsonString(relayMessageSchema));
const encodeText = (text: string) => new TextEncoder().encode(text);
const hash = async (data: BufferSource) =>
  Base64Url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));

const request = (path: string, headers: Record<string, string> = {}) =>
  exports.default.fetch(
    new Request(`https://relay.test${path}`, {
      headers: { upgrade: "websocket", "cf-connecting-ip": crypto.randomUUID(), ...headers },
    }),
  );

/** Reads what arrives on a socket in order, and a close as the last. */
function open(response: Response) {
  const socket = response.webSocket;
  if (!socket) {
    throw new Error(`Refused with ${response.status}`);
  }
  const received: unknown[] = [];
  socket.binaryType = "arraybuffer";
  socket.addEventListener("message", ({ data }) => {
    received.push(typeof data === "string" ? data : [...new Uint8Array(data)]);
  });
  socket.addEventListener("close", ({ code }) => {
    received.push({ code });
  });
  socket.accept();
  return {
    send: (data: Uint8Array | string) => socket.send(data),
    close: () => socket.close(1000),
    next: async () => {
      await vi.waitFor(() => expect(received).not.toHaveLength(0), { interval: 2 });
      return received.shift();
    },
  };
}

async function createIdentity() {
  const keys = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  if (!("privateKey" in keys)) {
    throw new Error("Expected a key pair");
  }
  const publicKey = await crypto.subtle.exportKey("raw", keys.publicKey);
  if (!(publicKey instanceof ArrayBuffer)) {
    throw new TypeError("Expected bytes");
  }
  return {
    privateKey: keys.privateKey,
    id: await hash(publicKey),
    publicKeyText: Base64Url.encode(new Uint8Array(publicKey)),
  };
}
type Identity = Awaited<ReturnType<typeof createIdentity>>;

/** The answer of `signer` to the challenge of the server `id`. */
async function connectServer(signer: Identity, id = signer.id, change = (nonce: string) => nonce) {
  const socket = open(await request(serverPath(id)));
  const challenge = parseMessage(await socket.next());
  if (challenge.type !== "challenge") {
    throw new Error("Expected a challenge");
  }
  const signature = await crypto.subtle.sign(
    "Ed25519",
    signer.privateKey,
    encodeText(proofText(change(challenge.nonce))),
  );
  socket.send(
    JSON.stringify({
      type: "prove",
      publicKey: signer.publicKeyText,
      signature: Base64Url.encode(new Uint8Array(signature)),
    }),
  );
  return {
    ...socket,
    terms: challenge.terms,
    say: (message: ServerMessage) => socket.send(JSON.stringify(message)),
    nextMessage: async () => parseMessage(await socket.next()),
  };
}

const requestDevice = (id: string, token: string) =>
  request(devicePath(id), { "sec-websocket-protocol": `${SUBPROTOCOL}, ${token}` });

/** Waits until the relay has read that the server allows this device. */
const connectDevice = (id: string, token: string) =>
  vi.waitFor(async () => open(await requestDevice(id, token)), { interval: 2 });

/** Of the relay for one server, until it hibernates. */
const changeSettings = (
  id: string,
  settings: Partial<Pick<Cloudflare.Env, "ACCOUNTS" | "MAX_DEVICES">>,
) =>
  runInDurableObject(env.SERVERS.getByName(id), (relay) => {
    const { SERVERS, ATTEMPTS } = env;
    Object.assign(relay, { env: { SERVERS, ATTEMPTS, ...settings } });
  });
const noAccounts = { hasServer: () => Promise.resolve(false) };

async function setUp(...tokens: string[]) {
  const identity = await createIdentity();
  const server = await connectServer(identity);
  expect(await server.nextMessage()).toStrictEqual({ type: "accepted" });
  const allow = async (...allowed: string[]) => {
    const devices = await Promise.all(allowed.map((token) => hash(encodeText(token))));
    server.say({ type: "devices", devices });
  };
  await allow(...tokens);
  return { identity, id: identity.id, server, allow };
}

afterEach(() => {
  vi.useRealTimers();
});

it("has nothing but the two sockets", async () => {
  const { id } = await createIdentity();
  const page = await request("/");
  expect(page.status).toBe(404);
  expect(await page.text()).toBe("");
  expect((await request(`${serverPath(id)}/more`)).status).toBe(404);
  expect((await request(serverPath(id), { upgrade: "" })).status).toBe(426);
});

it("refuses a server whose signature is for another nonce", async () => {
  const server = await connectServer(await createIdentity(), undefined, (nonce) => `${nonce}x`);
  expect(await server.next()).toStrictEqual({ code: closeCodes.unproven });
});

it("refuses a server whose key does not fit the ID", async () => {
  const victim = await createIdentity();
  const server = await connectServer(await createIdentity(), victim.id);
  expect(await server.next()).toStrictEqual({ code: closeCodes.unproven });
});

it("closes a server socket that proves nothing", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const { id } = await createIdentity();
  const response = await request(serverPath(id));
  await runInDurableObject(env.SERVERS.getByName(id), () => {
    vi.runAllTimers();
  });
  vi.useRealTimers();
  const socket = open(response);
  await socket.next();
  expect(await socket.next()).toStrictEqual({ code: closeCodes.unproven });
});

it("refuses devices with an unknown token", async () => {
  const { id } = await setUp("a");
  await connectDevice(id, "a");
  expect((await requestDevice(id, "unknown")).status).toBe(403);
});

it("passes frames to the right device only, also after hibernation", async () => {
  const { id, server } = await setUp("a", "b");
  const response = await vi.waitFor(async () => {
    const answer = await requestDevice(id, "a");
    expect(answer.status).toBe(101);
    return answer;
  });
  expect(response.headers.get("sec-websocket-protocol")).toBe(SUBPROTOCOL);
  const a = open(response);
  const b = await connectDevice(id, "b");
  expect(await server.nextMessage()).toStrictEqual({
    type: "open",
    connection: 1,
    device: await hash(encodeText("a")),
  });
  expect(await server.nextMessage()).toMatchObject({ type: "open", connection: 2 });

  await evictDurableObject(env.SERVERS.getByName(id));
  server.send(joinFrame(2, Uint8Array.of(20)));
  server.send(joinFrame(1, Uint8Array.of(10)));
  expect(await a.next()).toStrictEqual([10]);
  expect(await b.next()).toStrictEqual([20]);
  b.send(Uint8Array.of(21, 22));
  expect(await server.next()).toStrictEqual([0, 0, 0, 2, 21, 22]);

  b.close();
  expect(await server.nextMessage()).toStrictEqual({ type: "close", connection: 2 });
  await connectDevice(id, "b");
  expect(await server.nextMessage()).toMatchObject({ type: "open", connection: 3 });
  server.say({ type: "close", connection: 1 });
  expect(await a.next()).toStrictEqual({ code: 1000 });
});

it("closes a device that left the list and refuses it from then on", async () => {
  const { id, server, allow } = await setUp("a", "b");
  const a = await connectDevice(id, "a");
  const b = await connectDevice(id, "b");
  await allow("b", "c");
  expect(await a.next()).toStrictEqual({ code: closeCodes.revoked });
  expect((await requestDevice(id, "a")).status).toBe(403);
  await connectDevice(id, "c");
  server.send(joinFrame(2, Uint8Array.of(1)));
  expect(await b.next()).toStrictEqual([1]);
});

it("replaces the server socket and closes the devices of the old one", async () => {
  const { identity, id, server } = await setUp("a");
  const device = await connectDevice(id, "a");
  await server.next();
  const newServer = await connectServer(identity);
  expect(await server.next()).toStrictEqual({ code: closeCodes.replaced });
  expect(await device.next()).toStrictEqual({ code: closeCodes.serverGone });
  // It is no longer known who may connect, which is no reason to tell a device that it may not.
  expect((await requestDevice(id, "a")).status).toBe(503);
  expect(await newServer.nextMessage()).toStrictEqual({ type: "accepted" });
  newServer.say({ type: "devices", devices: [await hash(encodeText("a"))] });
  await connectDevice(id, "a");
  expect(await newServer.nextMessage()).toMatchObject({ type: "open", connection: 1 });
});

it("keeps the server socket when someone without its key connects", async () => {
  const { id, server } = await setUp("a");
  const device = await connectDevice(id, "a");
  const intruder = await connectServer(await createIdentity(), id);
  expect(await intruder.next()).toStrictEqual({ code: closeCodes.unproven });
  server.send(joinFrame(1, Uint8Array.of(1)));
  expect(await device.next()).toStrictEqual([1]);
});

it("closes the devices when the server goes, and refuses them until it is back", async () => {
  const { id, server } = await setUp("a");
  const device = await connectDevice(id, "a");
  server.close();
  expect(await device.next()).toStrictEqual({ code: closeCodes.serverGone });
  expect((await requestDevice(id, "a")).status).toBe(503);
});

it("allows 6 devices, as its settings say", async () => {
  const tokens = Array.from({ length: 6 }, (_, index) => `device-${index}`);
  const { id, server, allow } = await setUp(...tokens);
  expect(server.terms).toStrictEqual({ needsAccount: true, maxDevices: 6 });
  await connectDevice(id, "device-5");
  await server.next();
  await allow(...tokens, "device-6");
  expect(await server.next()).toStrictEqual({ code: 1008 });
});

it("refuses a server without an account", async () => {
  const identity = await createIdentity();
  await changeSettings(identity.id, { ACCOUNTS: noAccounts });
  const server = await connectServer(identity);
  expect(await server.next()).toStrictEqual({ code: closeCodes.noAccount });
});

it("closes a server that lost its account when a device connects", async () => {
  const { id, server } = await setUp("a", "b");
  const a = await connectDevice(id, "a");
  await server.next();
  await changeSettings(id, { ACCOUNTS: noAccounts });
  expect((await requestDevice(id, "b")).status).toBe(503);
  expect(await server.next()).toStrictEqual({ code: closeCodes.noAccount });
  expect(await a.next()).toStrictEqual({ code: closeCodes.serverGone });
});

it("closes the server and its devices at once when its account ends", async () => {
  const { id, server } = await setUp("a");
  const a = await connectDevice(id, "a");
  await server.next();
  await env.SERVERS.getByName(id).endAccount();
  expect(await server.next()).toStrictEqual({ code: closeCodes.noAccount });
  expect(await a.next()).toStrictEqual({ code: closeCodes.serverGone });
});

it("closes a server that an older version of the relay accepted, so that it connects again", async () => {
  const { identity, id, server } = await setUp("a");
  const a = await connectDevice(id, "a");
  await server.next();
  const relay = env.SERVERS.getByName(id);
  await runInDurableObject(relay, (_, ctx) => {
    ctx.getWebSockets("server")[0]?.serializeAttachment({ role: "server", devices: [] });
  });
  await evictDurableObject(relay);
  expect((await requestDevice(id, "a")).status).toBe(503);
  expect(await server.next()).toStrictEqual({ code: 1012 });
  expect(await a.next()).toStrictEqual({ code: closeCodes.serverGone });
  const again = await connectServer(identity);
  expect(await again.nextMessage()).toStrictEqual({ type: "accepted" });
});

it("requires no account and allows 20 devices without settings", async () => {
  const identity = await createIdentity();
  await changeSettings(identity.id, {});
  const server = await connectServer(identity);
  expect(server.terms).toStrictEqual({ needsAccount: false, maxDevices: MAX_DEVICES });
  expect(await server.nextMessage()).toStrictEqual({ type: "accepted" });
  const tokens = Array.from({ length: MAX_DEVICES }, (_, index) => `device-${index}`);
  const devices = await Promise.all(tokens.map((token) => hash(encodeText(token))));
  server.say({ type: "devices", devices });
  await connectDevice(identity.id, `device-${MAX_DEVICES - 1}`);
  expect(await server.nextMessage()).toMatchObject({ type: "open" });
});

it("gives devices that connect at the same time numbers of their own", async () => {
  const { id, server } = await setUp("a", "b");
  await connectDevice(id, "a");
  await server.next();
  await Promise.all([connectDevice(id, "a"), connectDevice(id, "b")]);
  const opened = [await server.nextMessage(), await server.nextMessage()];
  expect(opened).toMatchObject([{ connection: 2 }, { connection: 3 }]);
});

it("closes a device that sends a frame over the limit", async () => {
  const { id, server } = await setUp("a");
  const device = await connectDevice(id, "a");
  await server.next();
  device.send(new Uint8Array(MAX_DATA_BYTES));
  expect(await server.next()).toHaveLength(4 + MAX_DATA_BYTES);
  device.send(new Uint8Array(MAX_DATA_BYTES + 1));
  expect(await device.next()).toStrictEqual({ code: 1009 });
  expect(await server.nextMessage()).toStrictEqual({ type: "close", connection: 1 });
});

it("answers pings of both sides", async () => {
  const { id, server } = await setUp("a");
  const device = await connectDevice(id, "a");
  await server.next();
  for (const socket of [server, device]) {
    socket.send(PING);
    expect(await socket.next()).toBe(PONG);
  }
});

it("limits the attempts of one address", async () => {
  const { id } = await createIdentity();
  const attempt = async (address: string) =>
    (await request(devicePath(id), { "cf-connecting-ip": address })).status;
  // The limit is 60 a minute, and a new minute may start halfway.
  const attempts = Array.from({ length: 121 }, () => attempt("192.0.2.1"));
  expect(await Promise.all(attempts)).toContain(429);
  expect(await attempt("192.0.2.2")).toBe(403);
});
