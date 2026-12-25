import { parseUnknownOrNull } from "#/lib/zod/json.ts";
import { apiFailureSchema } from "#/lib/api/schemas.ts";

/** Opens a session for this browser. Returns why it could not, or null when it did. */
export async function redeemLink(token: string): Promise<string | null> {
  const response = await fetch("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ link: token }),
  });
  if (response.ok) {
    return null;
  }
  const body: unknown = await response.json().catch(() => null);
  return (
    parseUnknownOrNull(apiFailureSchema, body)?.error.message ?? "The link could not be checked."
  );
}
