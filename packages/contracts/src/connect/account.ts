/** What a server says to the account service of our relay. It proves only that it has its key. */
import * as Schema from "effect/Schema";

import { bytes32Schema, proofSchema } from "./proof.ts";

/** What a server can ask for. It takes the nonce of a new challenge each time. */
export type AccountAction = "request" | "email" | "disconnect";

/**
 * Where the sign-in of an MCP server returns to when it began on a phone. No page is there: iOS gives
 * the address to our app instead of opening it, because the app and the account service name each other. A page that passed the answer on could be used to take the access of a stranger.
 */
export const MCP_RETURN_URL = "https://account.clanki.ai/mcp-sign-in";

export const CHALLENGE_PATH = "/api/server/challenge";
export const accountPath = (action: AccountAction) => `/api/server/${action}`;

/** Differs from what a server signs for a relay, so that neither can use the proof of the other. */
export const accountProofText = (action: AccountAction, nonce: string) =>
  `clanki-account-${action}-v1${nonce}`;

export const accountChallengeSchema = Schema.Struct({ nonce: bytes32Schema });

export const accountProofSchema = Schema.Struct({ nonce: bytes32Schema, ...proofSchema.fields });

/** Waits until someone who signed in at the address confirms it. */
export const accountRequestSchema = Schema.Struct({
  url: Schema.String,
  /** The page at the address shows the same one. */
  code: Schema.String,
  expiresAt: Schema.DateFromString,
});

/** Null when the server belongs to no account. */
export const accountEmailSchema = Schema.Struct({ email: Schema.NullOr(Schema.String) });

/** What the account service can tell the object that the relay has for each server. */
export type RelayedServer = {
  /** Closes the connections of the server and its devices, because it has no account any more. */
  endAccount: () => Promise<void>;
};

/** What the relay can ask, over a binding that only our own Workers have. */
export type AccountCheck = {
  hasServer: (serverId: string) => Promise<boolean>;
};
