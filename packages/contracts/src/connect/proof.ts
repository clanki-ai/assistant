import * as Base64Url from "effect/encoding/Base64Url";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

/** 32 bytes in base64url, without padding. */
export const bytes32Schema = Schema.String.check(Schema.isPattern(/^[\w-]{43}$/));

/** Shows that a server has the Ed25519 key behind its ID, the SHA-256 of the public key. */
export const proofSchema = Schema.Struct({
  publicKey: bytes32Schema,
  /** 64 bytes in base64url. */
  signature: Schema.String.check(Schema.isPattern(/^[\w-]{86}$/)),
});

const decode = (text: string) => new Uint8Array(Result.getOrThrow(Base64Url.decode(text)));

/** The ID of the server that signed the text, or null when the signature does not fit. */
export async function readProof(
  { publicKey, signature }: typeof proofSchema.Type,
  text: string,
): Promise<string | null> {
  const keyBytes = decode(publicKey);
  const key = await crypto.subtle.importKey("raw", keyBytes, "Ed25519", false, ["verify"]);
  const isRight = await crypto.subtle.verify(
    "Ed25519",
    key,
    decode(signature),
    new TextEncoder().encode(text),
  );
  return isRight
    ? Base64Url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", keyBytes)))
    : null;
}
