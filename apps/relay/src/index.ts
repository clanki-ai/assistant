import { devicePath, serverIdSchema, serverPath } from "@clanki/contracts/connect/relay";
import { parseOrNull } from "@clanki/contracts/parse";

export { ServerRelay } from "./server-relay.ts";

const refuse = (status: number) => new Response(null, { status });

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const serverId = parseOrNull(serverIdSchema, pathname.split("/")[2]);
    if (serverId === null || ![serverPath(serverId), devicePath(serverId)].includes(pathname)) {
      return refuse(404);
    }
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return refuse(426);
    }
    // Counts every attempt, because only the object knows which fail, and reaching it costs money.
    const address = request.headers.get("cf-connecting-ip") ?? "";
    const { success } = await env.ATTEMPTS.limit({ key: address });
    return success ? env.SERVERS.getByName(serverId).fetch(request) : refuse(429);
  },
} satisfies ExportedHandler<Cloudflare.Env>;
