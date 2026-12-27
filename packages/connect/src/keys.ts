import { x25519 } from "@noble/curves/ed25519.js";
import * as Result from "effect/Result";
import * as Base64Url from "effect/encoding/Base64Url";

export type KeyPair = { secretKey: Uint8Array; publicKey: Uint8Array };

export function createKeyPair(): KeyPair {
  return x25519.keygen();
}

/** For a server that only saves its secret key. */
export function toKeyPair(secretKey: Uint8Array): KeyPair {
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) };
}

export function formatPublicKey(publicKey: Uint8Array): string {
  return Base64Url.encode(publicKey);
}

/** Null for text that is not a public key. */
export function parsePublicKey(text: string): Uint8Array | null {
  const bytes = Result.getOrNull(Base64Url.decode(text));
  return bytes?.length === x25519.lengths.publicKey ? bytes : null;
}
