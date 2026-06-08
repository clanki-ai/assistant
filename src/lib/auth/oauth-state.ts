import { getAuthEnv } from "#/lib/auth/config.ts";
import { randomBase64url, signPayload, verifySignedPayload } from "#/lib/auth/crypto.ts";

type OAuthStatePayload = {
  state: string;
  verifier: string;
  redirect: string;
  exp: number;
};

export async function createSignedOAuthState(state: string, verifier: string, redirect: string) {
  const { sessionSecret } = getAuthEnv();
  const payload = JSON.stringify({
    state,
    verifier,
    redirect,
    exp: Date.now() + 10 * 60 * 1000,
  } satisfies OAuthStatePayload);

  return signPayload(payload, sessionSecret);
}

export async function parseSignedOAuthState(signed: string) {
  const { sessionSecret } = getAuthEnv();
  const payload = await verifySignedPayload(signed, sessionSecret);
  if (!payload) return null;

  try {
    const parsed = JSON.parse(payload) as OAuthStatePayload;
    if (
      !parsed.state ||
      !parsed.verifier ||
      typeof parsed.redirect !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createOAuthState() {
  return randomBase64url(32);
}
