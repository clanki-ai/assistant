import {
  type PairingLink,
  type PairingLinkProblem,
  parsePairingLink,
} from "@clanki/client/pairing-link";
import { desktopConnectionApi, desktopLinkApi } from "@clanki/contracts/api/desktop";
import { parseJsonRecord, parseUnknown } from "@clanki/contracts/parse";

import type { Problem } from "./connection.ts";
import { describeServer } from "./pairing-link.ts";

const LINK_ERRORS: Record<PairingLinkProblem, string> = {
  "not-a-link":
    "This is not a link that connects a computer. On the computer that runs Clanki, open Settings and choose “Connect a phone or another computer” under Account.",
  "not-secure": "This link is not secure. Clanki only connects to an address with https://.",
};

type SetupOptions = {
  allowLocal: boolean;
  getState: () => { link: string | null; problem: Problem | null; isElsewhere: boolean };
  connect: (link: PairingLink) => Promise<void>;
  retry: () => Promise<void>;
  returnToOwnServer: () => Promise<void>;
};

/** Answers the page that chooses a server, which runs in an Electron session of its own. */
export function createSetup({ allowLocal, getState, ...actions }: SetupOptions) {
  const readLink = async (request: Request): Promise<PairingLink> => {
    const body = parseJsonRecord(await request.text());
    const { link } = parseUnknown(desktopLinkApi.endpoints.POST.body, body, "Send a link");
    const parsed = parsePairingLink(link, allowLocal);
    if (typeof parsed !== "string") {
      return parsed;
    }
    throw new Error(LINK_ERRORS[parsed]);
  };

  const run = async (request: Request): Promise<unknown> => {
    switch (`${request.method} ${new URL(request.url).pathname}`) {
      case `GET ${desktopConnectionApi.path}`:
        return getState();
      case `PUT ${desktopConnectionApi.path}`:
        return actions.connect(await readLink(request));
      case `POST ${desktopConnectionApi.path}`:
        return actions.retry();
      case `DELETE ${desktopConnectionApi.path}`:
        return actions.returnToOwnServer();
      case `POST ${desktopLinkApi.path}`:
        return { server: describeServer(await readLink(request)) };
      default:
        throw new Error("The desktop app does not have this");
    }
  };

  return async (request: Request): Promise<Response> => {
    try {
      const data = await run(request);
      return data === undefined ? new Response(null, { status: 204 }) : Response.json({ data });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return Response.json({ error: { code: "not_connected", message } }, { status: 400 });
    }
  };
}
