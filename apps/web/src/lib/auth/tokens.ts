import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Names a stored row and proves the right to use it. Only a hash of the secret half is stored. */
export type Token = { id: string; secret: string };

const TOKEN_PATTERN = /^([\w-]{22})\.([\w-]{43})$/;

export function createToken(): Token {
  return {
    id: randomBytes(16).toString("base64url"),
    secret: randomBytes(32).toString("base64url"),
  };
}

export function formatToken({ id, secret }: Token): string {
  return `${id}.${secret}`;
}

export function parseToken(text: string): Token | null {
  const [, id, secret] = TOKEN_PATTERN.exec(text) ?? [];
  return id && secret ? { id, secret } : null;
}

/** The secrets are random and long, so a plain hash cannot be reversed by guessing. */
export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** Takes equally long whatever the difference is. */
export function matchesHash(secret: string, hash: string): boolean {
  const actual = Buffer.from(hashSecret(secret));
  const expected = Buffer.from(hash);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
