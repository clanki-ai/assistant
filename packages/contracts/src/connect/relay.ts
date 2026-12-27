/** What the relay, the server and its devices say to each other. The relay cannot read the data itself. */
import * as Schema from "effect/Schema";

import { bytes32Schema, proofSchema } from "./proof.ts";

/** A device sends its token as a second subprotocol, because every WebSocket client can do that. */
export const SUBPROTOCOL = "clanki-connect.v1";

/** Of any relay. Its settings can allow fewer. */
export const MAX_DEVICES = 20;
export const MAX_DATA_BYTES = 64 * 1024;

/** A text frame that the relay answers with `PONG`, for clients that cannot send a WebSocket ping. */
export const PING = "ping";
export const PONG = "pong";

/** Why the relay closed a socket. It also uses the standard 1000, 1008 and 1009. */
export const closeCodes = {
  /** The server did not prove in time that it has the key of its ID. */
  unproven: 4001,
  /** Another socket of the same server took over. */
  replaced: 4002,
  /** The server of this device is gone. */
  serverGone: 4003,
  /** The server no longer allows this device. */
  revoked: 4004,
  /** This relay requires an account, and the server belongs to none. */
  noAccount: 4005,
} as const;

/** The SHA-256 of the server's Ed25519 public key. */
export { bytes32Schema as serverIdSchema } from "./proof.ts";
/** The SHA-256 of a device token, as UTF-8 text. */
const deviceSchema = bytes32Schema;
/** Counts up for every device that connects, and is not used again on the same server socket. */
const connectionSchema = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 0xff_ff_ff_ff }));

export const serverPath = (serverId: string) => `/server/${serverId}`;
export const devicePath = (serverId: string) => `/device/${serverId}`;

/** The UTF-8 text that the server signs, with the nonce as it was in the challenge. */
export const proofText = (nonce: string) => `clanki-connect-server-v1${nonce}`;

const relayTermsSchema = Schema.Struct({
  needsAccount: Schema.Boolean,
  maxDevices: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_DEVICES })),
});

export type RelayTerms = typeof relayTermsSchema.Type;

export const relayMessageSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("challenge"),
    nonce: bytes32Schema,
    /** Relays from before there were accounts do not send it, and send no `accepted` either. */
    terms: Schema.optionalKey(relayTermsSchema),
  }),
  /** The proof was right, and the server may use this relay. */
  Schema.Struct({ type: Schema.Literal("accepted") }),
  Schema.Struct({
    type: Schema.Literal("open"),
    connection: connectionSchema,
    device: deviceSchema,
  }),
  Schema.Struct({ type: Schema.Literal("close"), connection: connectionSchema }),
]);
export type RelayMessage = typeof relayMessageSchema.Type;

export const proveSchema = Schema.Struct({
  type: Schema.Literal("prove"),
  ...proofSchema.fields,
});

export const serverMessageSchema = Schema.Union([
  /**
   * All devices that may connect from now on. The relay closes the others, and forgets the list
   * when this server socket ends, so a server sends it after each proof and after each change.
   */
  Schema.Struct({
    type: Schema.Literal("devices"),
    devices: Schema.Array(deviceSchema).check(Schema.isMaxLength(MAX_DEVICES)),
  }),
  Schema.Struct({ type: Schema.Literal("close"), connection: connectionSchema }),
]);
export type ServerMessage = typeof serverMessageSchema.Type;

const CONNECTION_BYTES = 4;

/** A frame on the server socket: the connection number, big endian, and the data. */
export function joinFrame(connection: number, data: Uint8Array) {
  const frame = new Uint8Array(CONNECTION_BYTES + data.length);
  new DataView(frame.buffer).setUint32(0, connection);
  frame.set(data, CONNECTION_BYTES);
  return frame;
}

export function splitFrame(frame: Uint8Array) {
  if (frame.length < CONNECTION_BYTES) {
    return null;
  }
  return {
    connection: new DataView(frame.buffer, frame.byteOffset).getUint32(0),
    data: frame.subarray(CONNECTION_BYTES),
  };
}
