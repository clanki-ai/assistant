/** What `pnpm dev` runs: the Worker with a sign-in that needs no outside service. */
import { betterAuth } from "better-auth";
import { testUtils } from "better-auth/plugins";

import { createApp } from "./app.ts";
import { getAuthOptions, type Env } from "./auth.ts";

export { Accounts } from "./index.ts";

/** Makes the user when there is none yet. */
export async function signInAs(env: Env, email: string) {
  const auth = betterAuth({ ...getAuthOptions(env), plugins: [testUtils()] });
  const { internalAdapter, test } = await auth.$context;
  const found = await internalAdapter.findUserByEmail(email);
  const user =
    found?.user ??
    (await internalAdapter.createUser(
      { email, name: "", emailVerified: true },
      { method: "test" },
    ));
  const { headers } = await test.login({ userId: user.id });
  return headers.get("cookie") ?? "";
}

export default {
  fetch: createApp({
    id: "local",
    label: "Continue as ada@example.com",
    signIn: async (env) =>
      new Headers({
        "set-cookie": `${await signInAs(env, "ada@example.com")}; Path=/; HttpOnly; SameSite=Lax`,
      }),
  }),
} satisfies ExportedHandler<Env>;
