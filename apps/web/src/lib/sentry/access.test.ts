import { expect, it } from "vite-plus/test";

import { withoutAccess } from "./access.ts";

const origin = "http://127.0.0.1:3000";

/** What Sentry adds to an error that a request caused. */
const report = (path: string) => ({
  type: undefined,
  request: {
    method: "POST",
    url: origin + path,
    query_string: path.split("?")[1],
    headers: { cookie: "clanki_session_3000=token", accept: "*/*" },
    cookies: { clanki_session_3000: "token" },
    data: '{"secret":"the-secret"}',
  },
});

it("reports no session with an error", () => {
  const { request } = withoutAccess(report("/api/entities?a=b"));
  expect(request).toMatchObject({ url: `${origin}/api/entities?a=b`, headers: { accept: "*/*" } });
  expect(JSON.stringify(request)).not.toContain("token");
});

it.each(["/api/session", "/API//session/", "/api/session?link=token"])(
  "reports only the address of a failed request to %s",
  (path) => {
    const text = JSON.stringify(withoutAccess(report(path)));
    expect(text).toContain(`${origin}/`);
    expect(text).not.toMatch(/token|the-secret/i);
  },
);
