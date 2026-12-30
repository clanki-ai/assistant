import * as Context from "effect/Context";

import type { ReportError } from "@clanki/contracts/errors";
import type { CredentialStore } from "@clanki/db/credentials";

export type McpSettings = { readonly _: unique symbol };

export const McpSettings = Context.Service<
  McpSettings,
  {
    readonly credentials: CredentialStore;
    /** Where the browser returns to after a sign-in that began on this computer. */
    readonly getRedirectUrl: () => string;
    readonly onError: ReportError;
  }
>("@clanki/mcp/McpSettings");
