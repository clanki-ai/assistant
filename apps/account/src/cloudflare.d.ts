import type { D1Migration } from "@cloudflare/vitest-plugin";

import type { RelayedServer } from "@clanki/contracts/connect/account";

import type * as main from "./index.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      readonly DB: D1Database;
      readonly ATTEMPTS: RateLimit;
      /** The objects of the relay, by server ID. */
      readonly SERVERS: { getByName: (serverId: string) => RelayedServer };
      /** Where users open this Worker, such as `https://account.clanki.ai`. */
      readonly ORIGIN: string;
      readonly AUTH_SECRET?: string;
      readonly GOOGLE_CLIENT_ID?: string;
      readonly GOOGLE_CLIENT_SECRET?: string;
      readonly APPLE_CLIENT_ID?: string;
      readonly APPLE_TEAM_ID?: string;
      readonly APPLE_KEY_ID?: string;
      readonly APPLE_PRIVATE_KEY?: string;
      /** Only in tests. */
      readonly MIGRATIONS: D1Migration[];
    }
    interface GlobalProps {
      mainModule: typeof main;
    }
  }
}
