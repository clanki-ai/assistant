import type * as main from "./index.ts";
import type { ServerRelay } from "./server-relay.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      readonly SERVERS: DurableObjectNamespace<ServerRelay>;
      readonly ATTEMPTS: RateLimit;
    }
    interface GlobalProps {
      mainModule: typeof main;
      durableNamespaces: "ServerRelay";
    }
  }
}
