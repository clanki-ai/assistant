import { DurableObject } from "cloudflare:workers";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Schema from "effect/Schema";

import type { RelayedServer } from "@clanki/contracts/connect/account";
import { readProof } from "@clanki/contracts/connect/proof";
import {
  closeCodes,
  joinFrame,
  MAX_DATA_BYTES,
  MAX_DEVICES,
  PING,
  PONG,
  proofText,
  proveSchema,
  relayMessageSchema,
  serverMessageSchema,
  serverPath,
  splitFrame,
  SUBPROTOCOL,
  type RelayMessage,
  type ServerMessage,
} from "@clanki/contracts/connect/relay";
import { parseOrNull } from "@clanki/contracts/parse";

const PROOF_TIMEOUT_MS = 10_000;

/** Kept with a socket, because the object forgets the rest when it hibernates. */
const attachmentSchema = Schema.Union([
  Schema.Struct({
    role: Schema.Literal("unproven"),
    path: Schema.String,
    nonce: Schema.String,
  }),
  Schema.Struct({
    role: Schema.Literal("server"),
    id: Schema.String,
    lastConnection: Schema.Int,
    /** The hashes of the tokens of those that may connect. Null until the server has sent them. */
    devices: Schema.NullOr(Schema.Array(Schema.String)),
  }),
  Schema.Struct({
    role: Schema.Literal("device"),
    connection: Schema.Int,
    device: Schema.String,
  }),
]);
type Attachment = typeof attachmentSchema.Type;

const proveJsonSchema = Schema.fromJsonString(proveSchema);
const serverMessageJsonSchema = Schema.fromJsonString(serverMessageSchema);
const encodeMessage = Schema.encodeSync(Schema.fromJsonString(relayMessageSchema));

const attach = (socket: WebSocket, attachment: Attachment) =>
  socket.serializeAttachment(attachment);
const attachmentOf = (socket: WebSocket) =>
  parseOrNull(attachmentSchema, socket.deserializeAttachment());

/** Without its attachment, nothing listens to what the socket may still send. */
function drop(socket: WebSocket, code: number, reason: string) {
  socket.serializeAttachment(null);
  socket.close(code, reason);
}

const send = (server: WebSocket, message: RelayMessage) => server.send(encodeMessage(message));

const encodeText = (text: string) => new TextEncoder().encode(text);

const hash = async (bytes: Uint8Array) =>
  Base64Url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));

/** The relay of one server. It stores nothing: what it knows is attached to the open sockets. */
export class ServerRelay extends DurableObject implements RelayedServer {
  /** The object cannot hibernate while one of these runs. */
  private readonly proofTimers = new WeakMap<WebSocket, ReturnType<typeof setTimeout>>();

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    // Sockets stay open during a deploy, and an older version can have attached something else.
    for (const socket of ctx.getWebSockets("server")) {
      if (socket.readyState === WebSocket.OPEN && !attachmentOf(socket)) {
        this.dropServer(socket, 1012, "The relay was updated");
      }
    }
  }

  override async fetch(request: Request) {
    const { pathname } = new URL(request.url);
    return pathname.startsWith(serverPath(""))
      ? this.acceptServer(pathname)
      : this.acceptDevice(request);
  }

  private acceptServer(path: string) {
    const { 0: client, 1: socket } = new WebSocketPair();
    const nonce = Base64Url.encode(crypto.getRandomValues(new Uint8Array(32)));
    this.ctx.acceptWebSocket(socket, ["server"]);
    attach(socket, { role: "unproven", path, nonce });
    const terms = {
      needsAccount: this.env.ACCOUNTS !== undefined,
      maxDevices: this.env.MAX_DEVICES ?? MAX_DEVICES,
    };
    send(socket, { type: "challenge", nonce, terms });
    this.proofTimers.set(
      socket,
      setTimeout(() => drop(socket, closeCodes.unproven, "No proof in time"), PROOF_TIMEOUT_MS),
    );
    return new Response(null, { status: 101, webSocket: client });
  }

  endAccount() {
    const server = this.findServer();
    if (server) {
      this.dropServer(server.socket, closeCodes.noAccount, "No account");
    }
    return Promise.resolve();
  }

  /** Asks each time, because an account can end or move to another server at any moment. */
  private async mayUseRelay(serverId: string) {
    return this.env.ACCOUNTS === undefined || (await this.env.ACCOUNTS.hasServer(serverId));
  }

  private async acceptDevice(request: Request) {
    const [protocol, token] = (request.headers.get("sec-websocket-protocol") ?? "").split(
      /\s*,\s*/,
    );
    if (protocol !== SUBPROTOCOL || !token) {
      return new Response(null, { status: 403 });
    }
    const device = await hash(encodeText(token));
    const known = this.findServer();
    if (known?.devices?.includes(device) && !(await this.mayUseRelay(known.id))) {
      this.dropServer(known.socket, closeCodes.noAccount, "No account");
    }
    // Looks again, because another device can have connected during the check.
    const server = this.findServer();
    if (!server?.devices) {
      return new Response(null, { status: 503 });
    }
    if (!server.devices.includes(device)) {
      return new Response(null, { status: 403 });
    }

    const { id, devices } = server;
    const connection = server.lastConnection + 1;
    attach(server.socket, { role: "server", id, lastConnection: connection, devices });
    const { 0: client, 1: socket } = new WebSocketPair();
    this.ctx.acceptWebSocket(socket, ["device", String(connection)]);
    attach(socket, { role: "device", connection, device });
    send(server.socket, { type: "open", connection, device });
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "sec-websocket-protocol": SUBPROTOCOL },
    });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const from = attachmentOf(socket);
    switch (from?.role) {
      case "unproven": {
        clearTimeout(this.proofTimers.get(socket) ?? null);
        // A server may send more before it knows that its proof is right. That has to wait.
        await this.ctx.blockConcurrencyWhile(() => this.prove(socket, from, message));
        break;
      }
      case "server": {
        this.receiveFromServer(socket, from, message);
        break;
      }
      case "device": {
        this.receiveFromDevice(socket, from.connection, message);
        break;
      }
      case undefined: {
        break;
      }
    }
  }

  override webSocketClose(socket: WebSocket) {
    this.end(socket);
  }

  override webSocketError(socket: WebSocket) {
    this.end(socket);
  }

  private end(socket: WebSocket) {
    const from = attachmentOf(socket);
    if (from?.role === "unproven") {
      clearTimeout(this.proofTimers.get(socket) ?? null);
    } else if (from?.role === "server") {
      this.dropDevices();
    } else if (from?.role === "device") {
      this.tellClosed(from.connection);
    }
  }

  private async prove(
    socket: WebSocket,
    { path, nonce }: Extract<Attachment, { role: "unproven" }>,
    message: string | ArrayBuffer,
  ) {
    const proof = parseOrNull(proveJsonSchema, message);
    const id = proof && (await readProof(proof, proofText(nonce)));
    if (id === null || serverPath(id) !== path) {
      drop(socket, closeCodes.unproven, "Wrong proof");
      return;
    }
    if (!(await this.mayUseRelay(id))) {
      drop(socket, closeCodes.noAccount, "No account");
      return;
    }
    const old = this.findServer();
    if (old) {
      drop(old.socket, closeCodes.replaced, "Replaced by a new connection");
      this.dropDevices();
    }
    attach(socket, { role: "server", id, lastConnection: 0, devices: null });
    send(socket, { type: "accepted" });
  }

  private receiveFromServer(
    socket: WebSocket,
    from: Extract<Attachment, { role: "server" }>,
    message: string | ArrayBuffer,
  ) {
    if (typeof message === "string") {
      const control = parseOrNull(serverMessageJsonSchema, message);
      if (control) {
        this.control(socket, from, control);
      } else {
        this.dropServer(socket, 1008, "Unknown message");
      }
      return;
    }
    const frame = splitFrame(new Uint8Array(message));
    if (!frame) {
      this.dropServer(socket, 1008, "No connection number");
    } else if (frame.data.length > MAX_DATA_BYTES) {
      this.dropServer(socket, 1009, "Frame too large");
    } else {
      this.findDevice(frame.connection)?.send(frame.data);
    }
  }

  private receiveFromDevice(socket: WebSocket, connection: number, message: string | ArrayBuffer) {
    if (typeof message === "string") {
      drop(socket, 1008, "Only binary frames");
      this.tellClosed(connection);
    } else if (message.byteLength > MAX_DATA_BYTES) {
      drop(socket, 1009, "Frame too large");
      this.tellClosed(connection);
    } else {
      this.findServer()?.socket.send(joinFrame(connection, new Uint8Array(message)));
    }
  }

  private control(
    server: WebSocket,
    from: Extract<Attachment, { role: "server" }>,
    message: ServerMessage,
  ) {
    switch (message.type) {
      case "devices": {
        if (message.devices.length > (this.env.MAX_DEVICES ?? MAX_DEVICES)) {
          this.dropServer(server, 1008, "Too many devices");
          break;
        }
        attach(server, { ...from, devices: message.devices });
        for (const { socket, connection, device } of this.listDevices()) {
          if (!message.devices.includes(device)) {
            drop(socket, closeCodes.revoked, "Revoked");
            this.tellClosed(connection);
          }
        }
        break;
      }
      case "close": {
        const socket = this.findDevice(message.connection);
        if (socket) {
          drop(socket, 1000, "Closed by the server");
        }
        break;
      }
    }
  }

  private findServer() {
    for (const socket of this.ctx.getWebSockets("server")) {
      const attachment = attachmentOf(socket);
      if (attachment?.role === "server" && socket.readyState === WebSocket.OPEN) {
        return { ...attachment, socket };
      }
    }
    return null;
  }

  private findDevice(connection: number) {
    return this.listDevices(String(connection))[0]?.socket;
  }

  private listDevices(tag = "device") {
    return this.ctx.getWebSockets(tag).flatMap((socket) => {
      const attachment = attachmentOf(socket);
      return attachment?.role === "device" && socket.readyState === WebSocket.OPEN
        ? [{ socket, connection: attachment.connection, device: attachment.device }]
        : [];
    });
  }

  private dropDevices() {
    for (const { socket } of this.listDevices()) {
      drop(socket, closeCodes.serverGone, "The server is gone");
    }
  }

  private dropServer(socket: WebSocket, code: number, reason: string) {
    drop(socket, code, reason);
    this.dropDevices();
  }

  private tellClosed(connection: number) {
    const server = this.findServer();
    if (server) {
      send(server.socket, { type: "close", connection });
    }
  }
}
