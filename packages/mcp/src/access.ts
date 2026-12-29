import type { OAuthClientProvider, OAuthDiscoveryState } from "@modelcontextprotocol/client";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { parseOrNull } from "@clanki/contracts/parse";

const text = Schema.optional(Schema.String);
export const tokensSchema = Schema.Struct({
  access_token: Schema.String,
  token_type: Schema.String,
  refresh_token: text,
  scope: text,
});
const grantFields = Schema.Struct({
  client: Schema.Struct({
    client_id: Schema.String,
    client_secret: text,
    token_endpoint_auth_method: text,
  }),
  tokens: tokensSchema,
  /** Kept, so that the server cannot have the refresh token sent to another place later. */
  authorizationServerUrl: Schema.String,
});

/** What a sign-in gives, as text for the credential store. */
export const grantSchema = Schema.fromJsonString(grantFields);
export type Grant = typeof grantFields.Type;

/** The server says that it names itself in every answer to a sign-in. */
const namesItselfSchema = Schema.Struct({
  authorization_response_iss_parameter_supported: Schema.Literal(true),
});

/** What a server says about a sign-in with a code (RFC 8628). */
const codeEndpointsSchema = Schema.Struct({
  device_authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
});

const withoutSlash = (url: string) => url.replace(/\/$/, "");

export type Access = ReturnType<typeof createAccess>;

/** Holds what the SDK learns while it signs in or renews the access. Nothing here is saved yet. */
export function createAccess(
  redirectUrl: string,
  state: string,
  grant: Grant | null,
  /** Of the app that Clanki has there already, so that it does not register itself. */
  clientId?: string,
) {
  // The SDK sends saved access only to the authorization server that is its `issuer`.
  const issuer = grant?.authorizationServerUrl;
  let client: ReturnType<OAuthClientProvider["clientInformation"]> = grant
    ? { ...grant.client, issuer }
    : clientId === undefined
      ? undefined
      : { client_id: clientId };
  let tokens: ReturnType<OAuthClientProvider["tokens"]> = grant
    ? { ...grant.tokens, issuer }
    : undefined;
  let discovery: OAuthDiscoveryState | undefined = grant
    ? { authorizationServerUrl: grant.authorizationServerUrl }
    : undefined;
  let verifier = "";
  let signInUrl: string | null = null;
  let isChanged = false;

  const provider: OAuthClientProvider = {
    redirectUrl,
    // It would print errors, which can hold a token.
    sdkLogger: {},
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
    getCodeEndpoints: () =>
      parseOrNull(codeEndpointsSchema, discovery?.authorizationServerMetadata),
    saveTokens: (given: Grant["tokens"]) => {
      tokens = { ...given, issuer: discovery?.authorizationServerUrl };
      isChanged = true;
    },
    /**
     * Whether the answer to the sign-in is from the server that the user signed in to (RFC 9207). If
     * not, another server could get the code. The name that its metadata gives itself proves nothing.
     */
    isAnswerFrom: (iss: string | undefined): boolean =>
      iss === undefined
        ? parseOrNull(namesItselfSchema, discovery?.authorizationServerMetadata) === null
        : discovery !== undefined &&
          withoutSlash(iss) === withoutSlash(discovery.authorizationServerUrl),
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
