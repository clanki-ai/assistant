import type { AccountCheck } from "@clanki/contracts/connect/account";

import type * as main from "./index.ts";
import type { ServerRelay } from "./server-relay.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      readonly SERVERS: DurableObjectNamespace<ServerRelay>;
      readonly ATTEMPTS: RateLimit;
      /** With it, a server must belong to an account. */
      readonly ACCOUNTS?: AccountCheck;
      /** Per server. The most that any relay allows without it. */
      readonly MAX_DEVICES?: number;
    }
    interface GlobalProps {
      mainModule: typeof main;
      durableNamespaces: "ServerRelay";
    }
  }
}
