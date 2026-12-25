import { createFileRoute } from "@tanstack/react-router";

import { getConfig } from "#/config/index.ts";
import { getDb } from "#/db/index.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import type { SignInOptions } from "#/lib/api/schemas.ts";
import { hasAccount } from "#/lib/auth.ts";

/** Works without a session, because the login page needs it. */
export const Route = createFileRoute("/api/sign-in-options")({
  server: {
    handlers: {
      GET: async () =>
        runApiHandler(async () =>
          apiSuccess<SignInOptions>({
            canCreateAccount: !(await hasAccount(getDb())),
            google: getConfig().google !== null,
          }),
        ),
    },
  },
});
