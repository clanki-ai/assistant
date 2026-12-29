import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { mcpSignInCallbackApi } from "@clanki/contracts/api/endpoints";
import { MCP_RETURN_URL } from "@clanki/contracts/connect/account";
import { MCP_RETURN_PORT_HEADER, mcpReturnPortSchema } from "@clanki/contracts/integrations/mcp";
import { McpSettings } from "@clanki/mcp/settings";
import type { SignInPlace } from "@clanki/mcp/sign-in";
import type { Session } from "#/lib/auth/sessions.ts";
import { getConfig } from "#/config/index.ts";
import { credentials } from "#/lib/credentials.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

const parseReturnPort = Schema.decodeUnknownSync(mcpReturnPortSchema);

const getReturnUrl = (port: number) => `http://127.0.0.1:${port}${mcpSignInCallbackApi.path}`;

export const mcpSettings = Layer.succeed(McpSettings, {
  credentials,
  // Not the public address, which can be that of a proxy that this browser does not reach.
  getRedirectUrl: () => getReturnUrl(getConfig().port),
  onError: captureUnexpectedError,
});

/** The browser of another device cannot return to this computer, so its app brings the answer itself. */
export const getOtherDevice = ({ id, kind }: Session) => (kind === "app" ? id : null);

export function getSignInPlace({ headers }: Request, session: Session): SignInPlace {
  const device = getOtherDevice(session);
  if (device === null) {
    return { device, redirectUrl: getReturnUrl(getConfig().port) };
  }
  const port = headers.get(MCP_RETURN_PORT_HEADER);
  return {
    device,
    // For the phone an https address that iOS gives to the app, because not every server accepts the
    // address of an app.
    redirectUrl: port === null ? MCP_RETURN_URL : getReturnUrl(parseReturnPort(port)),
  };
}
