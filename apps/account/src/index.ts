import { WorkerEntrypoint } from "cloudflare:workers";

import type { AccountCheck } from "@clanki/contracts/connect/account";

import { createApp } from "./app.ts";
import { deleteExpired, hasServer } from "./servers.ts";

/** For the relay. Only a Worker with a binding to it can ask, and it learns nothing else. */
export class Accounts extends WorkerEntrypoint implements AccountCheck {
  hasServer(serverId: string) {
    return hasServer(this.env, serverId);
  }
}

export default {
  fetch: createApp(),
  scheduled: (_controller, env) => deleteExpired(env),
} satisfies ExportedHandler<Cloudflare.Env>;
