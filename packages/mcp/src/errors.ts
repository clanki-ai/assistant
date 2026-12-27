import {
  InvalidClientError,
  InvalidGrantError,
  UnauthorizedClientError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { AppError } from "@clanki/contracts/errors";

// None of these carries the original error, which can hold a token or a code.

export class McpSignInNeeded extends AppError {
  readonly _tag = "McpSignInNeeded";

  constructor(message = "The access to this server has ended. Sign in again.") {
    super(message, "mcp_sign_in_needed", 409);
  }
}

export class McpUnavailable extends AppError {
  readonly _tag = "McpUnavailable";

  constructor(message: string) {
    super(message, "mcp_unavailable", 502);
  }
}

/** Not `McpUnavailable`, because to try again could do the same thing twice. */
export class McpCallUnanswered extends AppError {
  readonly _tag = "McpCallUnanswered";

  constructor() {
    super(
      "The server gave no usable answer to this call. It may still have taken effect.",
      "mcp_call_unanswered",
      502,
    );
  }
}

export class McpSignInFailed extends AppError {
  readonly _tag = "McpSignInFailed";

  constructor(message = "The sign-in failed. Try again.") {
    super(message, "mcp_sign_in_failed", 502);
  }
}

export class NoMcpSignIn extends AppError {
  readonly _tag = "NoMcpSignIn";

  constructor() {
    super("This sign-in is over. Start again in Clanki.", "no_mcp_sign_in", 409);
  }
}

export class McpServerNotFound extends AppError {
  readonly _tag = "McpServerNotFound";

  constructor() {
    super("This server is not connected any more.", "mcp_server_not_found", 404);
  }
}

export class McpCatalogEntryNotFound extends AppError {
  readonly _tag = "McpCatalogEntryNotFound";

  constructor() {
    super("Clanki does not know this integration.", "mcp_catalog_entry_not_found", 404);
  }
}

export class McpAlreadyConnected extends AppError {
  readonly _tag = "McpAlreadyConnected";

  constructor(name: string) {
    super(`${name} is already connected.`, "mcp_already_connected", 409);
  }
}

export class McpToolNotFound extends AppError {
  readonly _tag = "McpToolNotFound";

  constructor() {
    super("The server does not offer this tool any more.", "mcp_tool_not_found", 404);
  }
}

/** With what the server says about it. */
export class McpToolFailed extends AppError {
  readonly _tag = "McpToolFailed";

  constructor(message: string) {
    super(message, "mcp_tool_failed", 502);
  }
}

export type McpError = McpSignInNeeded | McpUnavailable | McpSignInFailed;

const isRefusal = (error: unknown) =>
  error instanceof UnauthorizedError ||
  error instanceof InvalidGrantError ||
  error instanceof InvalidClientError ||
  error instanceof UnauthorizedClientError ||
  (error instanceof StreamableHTTPError && error.code === 401);

export function toMcpError(error: unknown, wantsSignIn: boolean): McpError {
  if (error instanceof McpUnavailable) {
    return error;
  }
  if (isRefusal(error)) {
    return new McpSignInNeeded();
  }
  return wantsSignIn
    ? new McpSignInFailed("The server wants a sign-in, but not of a kind that Clanki can do.")
    : new McpUnavailable("This address answers, but not like an MCP server. Check the address.");
}
