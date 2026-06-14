import { parseCookies } from "better-auth/cookies";

export function readRequestCookie(request: Request, name: string): string | undefined {
  const raw = request.headers.get("cookie");
  if (!raw) {
    return undefined;
  }

  return parseCookies(raw).get(name);
}
