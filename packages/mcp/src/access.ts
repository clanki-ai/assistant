import type {
  OAuthClientProvider,
  OAuthDiscoveryState,
} from "@modelcontextprotocol/sdk/client/auth.js";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const text = Schema.optional(Schema.String);
const grantFields = Schema.Struct({
  client: Schema.Struct({
    client_id: Schema.String,
    client_secret: text,
    token_endpoint_auth_method: text,
  }),
  tokens: Schema.Struct({
    access_token: Schema.String,
    token_type: Schema.String,
    refresh_token: text,
    scope: text,
  }),
  /** Kept, so that the server cannot have the refresh token sent to another place later. */
  authorizationServerUrl: Schema.String,
});

/** What a sign-in gives, as text for the credential store. */
export const grantSchema = Schema.fromJsonString(grantFields);
export type Grant = typeof grantFields.Type;

export type Access = ReturnType<typeof createAccess>;

/** Holds what the SDK learns while it signs in or renews the access. Nothing here is saved yet. */
export function createAccess(redirectUrl: string, state: string, grant: Grant | null) {
  let client: ReturnType<OAuthClientProvider["clientInformation"]> = grant?.client;
  let tokens: ReturnType<OAuthClientProvider["tokens"]> = grant?.tokens;
  let discovery: OAuthDiscoveryState | undefined = grant
    ? { authorizationServerUrl: grant.authorizationServerUrl }
    : undefined;
  let verifier = "";
  let signInUrl: string | null = null;
  let isChanged = false;

  const provider: OAuthClientProvider = {
    redirectUrl,
    clientMetadata: {
      client_name: "Clanki",
      redirect_uris: [redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    state: () => state,
    clientInformation: () => client,
    saveClientInformation: (saved) => {
      client = saved;
    },
    tokens: () => tokens,
    saveTokens: (saved) => {
      tokens = saved;
      isChanged = true;
    },
    codeVerifier: () => verifier,
    saveCodeVerifier: (saved) => {
      verifier = saved;
    },
    discoveryState: () => discovery,
    saveDiscoveryState: (saved) => {
      discovery = saved;
    },
    redirectToAuthorization: (url) => {
      signInUrl = url.href;
    },
  };

  return {
    provider,
    getSignInUrl: () => signInUrl,
    /** Null when there is nothing new to save. */
    getNewGrant: (): Grant | null =>
      isChanged
        ? Option.getOrNull(
            Schema.decodeUnknownOption(grantFields)({
              client,
              tokens,
              authorizationServerUrl: discovery?.authorizationServerUrl,
            }),
          )
        : null,
  };
}
