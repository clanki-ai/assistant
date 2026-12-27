import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import * as Base64Url from "effect/encoding/Base64Url";

import { proofText } from "@clanki/contracts/connect/relay";

/** How the relay knows the server, from an Ed25519 secret key of 32 bytes. */
export function createIdentity(secretKey: Uint8Array) {
  const publicKey = ed25519.getPublicKey(secretKey);
  return {
    serverId: Base64Url.encode(sha256(publicKey)),
    prove: (nonce: string) => ({
      type: "prove" as const,
      publicKey: Base64Url.encode(publicKey),
      signature: Base64Url.encode(
        ed25519.sign(new TextEncoder().encode(proofText(nonce)), secretKey),
      ),
    }),
  };
}
