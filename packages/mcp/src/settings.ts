import * as Context from "effect/Context";

import type { ReportError } from "@clanki/contracts/errors";
import type { CredentialStore } from "@clanki/db/credentials";

export class McpSettings extends Context.Service<
  McpSettings,
  {
    readonly credentials: CredentialStore;
    /** Where the browser returns to after a sign-in that began on this device. */
    readonly getRedirectUrl: (device: "computer" | "phone") => string;
    readonly onError: ReportError;
  }
>()("@clanki/mcp/McpSettings") {}
