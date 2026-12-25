import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { user } from "#/db/auth-schema.ts";
import { openTestDatabase } from "#/test/database.ts";

import { createAuth } from "./auth.ts";

const ORIGIN = "http://localhost:3000";

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let auth: ReturnType<typeof createAuth>;

beforeEach(async () => {
  database = await openTestDatabase();
  auth = createAuth({
    db: database.db,
    secret: "test-secret-that-is-long-enough-1234",
    baseUrl: ORIGIN,
    trustedOrigins: [ORIGIN],
    google: null,
  });
});
afterEach(() => database.dispose());

function post(path: string, email: string, { password = "correct-horse" } = {}) {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ name: "Ada", email, password }),
    }),
  );
}

const getSession = () => auth.handler(new Request(`${ORIGIN}/api/auth/get-session`));

const countUsers = () => database.db.$count(user);

describe("sign-in without Google", () => {
  it("lets the first person create the account and sign in again", async () => {
    expect((await post("sign-up/email", "ada@local.test")).status).toBe(200);

    const signIn = await post("sign-in/email", "ada@local.test");
    expect(signIn.status).toBe(200);
    expect(signIn.headers.get("set-cookie")).toContain("session_token");
    expect((await post("sign-in/email", "ada@local.test", { password: "wrong-one" })).status).toBe(
      401,
    );
  });

  it("closes sign-up once an account exists", async () => {
    await post("sign-up/email", "ada@local.test");

    expect((await post("sign-up/email", "eve@local.test")).status).toBe(403);
    expect(await countUsers()).toBe(1);
  });

  it("creates one account when several sign-ups arrive together", async () => {
    const responses = await Promise.all(
      ["a", "b", "c"].map((name) => post("sign-up/email", `${name}@local.test`)),
    );

    expect(responses.filter((response) => response.ok)).toHaveLength(1);
    expect(await countUsers()).toBe(1);
  });
});

describe("rate limits", () => {
  it("allows any number of session checks, but few attempts to sign in", async () => {
    // Better Auth only turns them on in production.
    (await auth.$context).rateLimit.enabled = true;

    const checks: number[] = [];
    for (let i = 0; i < 150; i++) {
      checks.push((await getSession()).status);
    }
    expect(new Set(checks)).toEqual(new Set([200]));

    const attempts: number[] = [];
    for (let i = 0; i < 4; i++) {
      attempts.push((await post("sign-in/email", "ada@local.test")).status);
    }
    expect(attempts).toEqual([401, 401, 401, 429]);
  });
});
