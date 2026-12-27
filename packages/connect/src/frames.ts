/**
 * What is inside an encrypted message: the type (1 byte), the number of the request (4 bytes, big
 * endian) and the payload. Both ends send the same types:
 *
 * - `head`: the first of a request or an answer, as JSON
 * - `chunk`: a part of the body
 * - `end`: the body is complete. Not sent when the head says that there is none.
 * - `cancel`: the app no longer wants the answer, or the server cannot give (the rest of) it
 */
import * as Schema from "effect/Schema";

import { parseJsonRecord, parseUnknown } from "@clanki/contracts/parse";

import { MAX_PLAINTEXT } from "./noise.ts";

const TYPES = ["head", "chunk", "end", "cancel"] as const;
export type FrameType = (typeof TYPES)[number];

export type Frame = { type: FrameType; id: number; payload: Uint8Array };

const HEADER_LENGTH = 5;
const MAX_PAYLOAD = MAX_PLAINTEXT - HEADER_LENGTH;

export function encodeFrame({ type, id, payload }: Frame): Uint8Array {
  if (payload.length > MAX_PAYLOAD) {
    throw new Error("The headers are too large");
  }
  const bytes = new Uint8Array(HEADER_LENGTH + payload.length);
  bytes[0] = TYPES.indexOf(type);
  new DataView(bytes.buffer).setUint32(1, id);
  bytes.set(payload, HEADER_LENGTH);
  return bytes;
}

/** The parts of a body that each fit in one frame. */
export function* splitBody(bytes: Uint8Array): Generator<Uint8Array> {
  for (let start = 0; start < bytes.length; start += MAX_PAYLOAD) {
    yield bytes.subarray(start, start + MAX_PAYLOAD);
  }
}

export function decodeFrame(bytes: Uint8Array): Frame {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = TYPES[view.getUint8(0)];
  if (type === undefined) {
    throw new Error("Unknown type of frame");
  }
  return { type, id: view.getUint32(1), payload: bytes.subarray(HEADER_LENGTH) };
}

// Pairs, because an answer can have more than one `set-cookie`.
const headersSchema = Schema.Array(Schema.Tuple([Schema.String, Schema.String]));

export const requestHeadSchema = Schema.Struct({
  method: Schema.String,
  // The server puts its own origin in front, which anything but a slash could change.
  path: Schema.String.check(Schema.isPattern(/^\//)),
  headers: headersSchema,
  hasBody: Schema.Boolean,
});

export const answerHeadSchema = Schema.Struct({
  status: Schema.Number,
  headers: headersSchema,
  hasBody: Schema.Boolean,
});

export function encodeHead(
  head: typeof requestHeadSchema.Type | typeof answerHeadSchema.Type,
): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(head));
}

export function decodeHead<Head>(schema: Schema.Decoder<Head>, payload: Uint8Array): Head {
  const json = parseJsonRecord(new TextDecoder().decode(payload));
  return parseUnknown(schema, json, "Unreadable head");
}
