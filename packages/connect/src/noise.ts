/**
 * `Noise_NK_25519_ChaChaPoly_SHA256` of the Noise specification, revision 34:
 *
 *     <- s
 *     ...
 *     -> e, es
 *     <- e, ee
 *
 * The app is the initiator. Only the server proves who it is.
 */
import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { createKeyPair, type KeyPair } from "./keys.ts";

const PROTOCOL_NAME = "Noise_NK_25519_ChaChaPoly_SHA256";
/** Raise it when the handshake or the frames change: the two ends then refuse each other. */
export const CHANNEL_VERSION = 1;
const PROLOGUE = utf8ToBytes(`clanki-connect-channel-v${CHANNEL_VERSION}`);
const EMPTY = new Uint8Array();

const KEY_LENGTH = 32;
const TAG_LENGTH = 16;
const MAX_NOISE_MESSAGE = 65_535;
export const MAX_PLAINTEXT = MAX_NOISE_MESSAGE - TAG_LENGTH;

/** `CipherState`. Counts the messages, so one that is missing, repeated or moved does not decrypt. */
class Cipher {
  private count = 0n;
  private readonly key: Uint8Array;

  constructor(key: Uint8Array) {
    this.key = key;
  }

  encrypt(plaintext: Uint8Array, authenticated: Uint8Array = EMPTY): Uint8Array {
    const message = chacha20poly1305(this.key, this.nonce(), authenticated).encrypt(plaintext);
    this.count += 1n;
    return message;
  }

  decrypt(message: Uint8Array, authenticated: Uint8Array = EMPTY): Uint8Array {
    const plaintext = chacha20poly1305(this.key, this.nonce(), authenticated).decrypt(message);
    this.count += 1n;
    return plaintext;
  }

  private nonce(): Uint8Array {
    if (this.count === 2n ** 64n - 1n) {
      throw new Error("The cipher was used up");
    }
    const nonce = new Uint8Array(12);
    new DataView(nonce.buffer).setBigUint64(4, this.count, true);
    return nonce;
  }
}

/** Two keys from `HKDF` of the specification, which is the one of RFC 5869 without `info`. */
function deriveKeys(chainingKey: Uint8Array, input: Uint8Array): [Uint8Array, Uint8Array] {
  const keys = hkdf(sha256, input, chainingKey, EMPTY, 2 * KEY_LENGTH);
  return [keys.slice(0, KEY_LENGTH), keys.slice(KEY_LENGTH)];
}

/** `SymmetricState`. */
class Transcript {
  // The name is exactly as long as a hash, and is then used as it is.
  private hash: Uint8Array = utf8ToBytes(PROTOCOL_NAME);
  private chainingKey = this.hash;

  constructor(prologue: Uint8Array, serverKey: Uint8Array) {
    this.mixHash(prologue);
    this.mixHash(serverKey);
  }

  mixHash(data: Uint8Array): void {
    this.hash = sha256(concatBytes(this.hash, data));
  }

  mixKey(sharedSecret: Uint8Array): Cipher {
    const [chainingKey, key] = deriveKeys(this.chainingKey, sharedSecret);
    this.chainingKey = chainingKey;
    return new Cipher(key);
  }

  encryptAndHash(cipher: Cipher, payload: Uint8Array): Uint8Array {
    const message = cipher.encrypt(payload, this.hash);
    this.mixHash(message);
    return message;
  }

  decryptAndHash(cipher: Cipher, message: Uint8Array): Uint8Array {
    const payload = cipher.decrypt(message, this.hash);
    this.mixHash(message);
    return payload;
  }

  split(): { fromApp: Cipher; fromServer: Cipher } {
    const [fromApp, fromServer] = deriveKeys(this.chainingKey, EMPTY);
    return { fromApp: new Cipher(fromApp), fromServer: new Cipher(fromServer) };
  }
}

export type Ciphers = { outgoing: Cipher; incoming: Cipher };

/** What the test vectors set. The channel sends no payload: the first one could be replayed. */
type HandshakeOptions = { prologue?: Uint8Array; ephemeral?: KeyPair; payload?: Uint8Array };

function takeKey(message: Uint8Array): [key: Uint8Array, rest: Uint8Array] {
  return [message.subarray(0, KEY_LENGTH), message.subarray(KEY_LENGTH)];
}

export function startHandshake(
  serverKey: Uint8Array,
  { prologue = PROLOGUE, ephemeral = createKeyPair(), payload = EMPTY }: HandshakeOptions = {},
) {
  const transcript = new Transcript(prologue, serverKey);
  transcript.mixHash(ephemeral.publicKey);
  const cipher = transcript.mixKey(x25519.getSharedSecret(ephemeral.secretKey, serverKey));
  const message = concatBytes(ephemeral.publicKey, transcript.encryptAndHash(cipher, payload));

  /** Throws when the answer is not from the owner of the server key. */
  const finish = (answer: Uint8Array): { payload: Uint8Array; ciphers: Ciphers } => {
    const [remoteKey, sealed] = takeKey(answer);
    transcript.mixHash(remoteKey);
    const answerCipher = transcript.mixKey(x25519.getSharedSecret(ephemeral.secretKey, remoteKey));
    const answerPayload = transcript.decryptAndHash(answerCipher, sealed);
    const { fromApp, fromServer } = transcript.split();
    return { payload: answerPayload, ciphers: { outgoing: fromApp, incoming: fromServer } };
  };
  return { message, finish };
}

/** Throws when the app expects another server key or another version. */
export function answerHandshake(
  server: KeyPair,
  message: Uint8Array,
  { prologue = PROLOGUE, ephemeral = createKeyPair(), payload = EMPTY }: HandshakeOptions = {},
): { answer: Uint8Array; payload: Uint8Array; ciphers: Ciphers } {
  const transcript = new Transcript(prologue, server.publicKey);
  const [remoteKey, sealed] = takeKey(message);
  transcript.mixHash(remoteKey);
  const cipher = transcript.mixKey(x25519.getSharedSecret(server.secretKey, remoteKey));
  const received = transcript.decryptAndHash(cipher, sealed);

  transcript.mixHash(ephemeral.publicKey);
  const answerCipher = transcript.mixKey(x25519.getSharedSecret(ephemeral.secretKey, remoteKey));
  const answer = concatBytes(ephemeral.publicKey, transcript.encryptAndHash(answerCipher, payload));
  const { fromApp, fromServer } = transcript.split();
  return { answer, payload: received, ciphers: { outgoing: fromServer, incoming: fromApp } };
}
