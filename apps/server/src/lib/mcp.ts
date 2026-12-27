import * as Layer from "effect/Layer";

import { mcpSignInCallbackApi } from "@clanki/contracts/api/endpoints";
import { MCP_RETURN_URL } from "@clanki/contracts/connect/account";
import { McpSettings } from "@clanki/mcp/settings";
import type { Session } from "#/lib/auth/sessions.ts";
import { getConfig } from "#/config/index.ts";
import { credentials } from "#/lib/credentials.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export const mcpSettings = Layer.succeed(McpSettings, {
  credentials,
  // For the phone an https address that iOS gives to the app, because not every server accepts the
  // address of an app. For the computer not the public address, which can be that of a proxy that this
  // browser does not reach.
  getRedirectUrl: (device) =>
    device === "phone"
      ? MCP_RETURN_URL
      : `http://127.0.0.1:${getConfig().port}${mcpSignInCallbackApi.path}`,
  onError: captureUnexpectedError,
});

/** The browser of a phone cannot return to this computer, so the phone brings the answer itself. */
export const getPhone = ({ id, kind }: Session) => (kind === "app" ? id : null);
