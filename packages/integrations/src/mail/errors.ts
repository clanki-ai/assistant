import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { AppError } from "@clanki/contracts/errors";
import { parseOrNull } from "@clanki/contracts/parse";

import type { MailProblem, MailProvider } from "@clanki/contracts/integrations/mail/provider";

const STATUS: Record<MailProblem["code"], number> = {
  mail_key_refused: 422,
  mail_not_allowed: 422,
  mail_setup_incomplete: 422,
  mail_limit_reached: 429,
  mail_not_secure: 502,
  mail_unreachable: 502,
  mail_message_unreadable: 502,
};

/**
 * The only errors that leave the mail connection. They never carry the original, because that may
 * hold the command with the key, or mail. `detail` is a code for the log.
 */
abstract class MailFailure extends AppError {
  readonly detail: string | undefined;

  constructor({ code, message }: MailProblem, detail?: string) {
    super(message, code, STATUS[code]);
    this.detail = detail;
  }
}

class MailKeyRefused extends MailFailure {
  readonly _tag = "MailKeyRefused";
}
class MailNotAllowed extends MailFailure {
  readonly _tag = "MailNotAllowed";
}
class MailSetupIncomplete extends MailFailure {
  readonly _tag = "MailSetupIncomplete";
}
class MailLimitReached extends MailFailure {
  readonly _tag = "MailLimitReached";
}
class MailNotSecure extends MailFailure {
  readonly _tag = "MailNotSecure";
}
class MailUnreachable extends MailFailure {
  readonly _tag = "MailUnreachable";
}
class MailMessageUnreadable extends MailFailure {
  readonly _tag = "MailMessageUnreadable";
}

const ERRORS = {
  mail_key_refused: MailKeyRefused,
  mail_not_allowed: MailNotAllowed,
  mail_setup_incomplete: MailSetupIncomplete,
  mail_limit_reached: MailLimitReached,
  mail_not_secure: MailNotSecure,
  mail_unreachable: MailUnreachable,
  mail_message_unreadable: MailMessageUnreadable,
} satisfies Record<MailProblem["code"], unknown>;

export type MailError = InstanceType<(typeof ERRORS)[MailProblem["code"]]>;

export const createMailError = (problem: MailProblem, detail?: string): MailError =>
  new ERRORS[problem.code](problem, detail);

export const isMailError = (error: unknown): error is MailError => error instanceof MailFailure;

/** No mailbox is connected, or it was disconnected meanwhile. */
export class NotConnected extends AppError {
  readonly _tag = "NotConnected";

  constructor() {
    super("Connect Gmail first.", "integration_not_connected", 409);
  }
}

/** A field that is left out when its value is something else. */
export const ifValid = <Value extends Schema.Constraint>(value: Value) =>
  Schema.optionalKey(value).pipe(Schema.catchDecoding(() => Effect.succeedNone));

const text = ifValid(Schema.String);
const libraryErrorSchema = Schema.Struct({
  code: text,
  authenticationFailed: ifValid(Schema.Boolean),
  responseStatus: text,
  serverResponseCode: text,
  response: text,
  responseText: text,
  reason: text,
});
const readLibraryError = (error: unknown) => parseOrNull(libraryErrorSchema, error) ?? {};

/** From the parser and the size limits of the library. */
const UNREADABLE = /^(?:ParserError\w*|MAX_IMAP_NESTING_REACHED|\w+TooLarge|TooManyTokens)$/;
/** From OpenSSL, about the certificate or the handshake. */
const INSECURE =
  /^(?:ERR_TLS|ERR_SSL|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|HOSTNAME_MISMATCH|EPROTO)/;
/** Codes are single words. Anything else could be text from elsewhere. */
const CODE = /^\w{1,60}$/;

/**
 * Whether the library, the server or the network made this error. Another one is a mistake in code, and
 * says nothing about the mailbox.
 */
export function isLibraryError(error: unknown): boolean {
  const { code, authenticationFailed, responseStatus } = readLibraryError(error);
  return code !== undefined || authenticationFailed === true || responseStatus !== undefined;
}

/** Explains an error of the library, or of the network below it, to the user. */
export function toMailError(error: unknown, provider: MailProvider): MailError {
  if (isMailError(error)) {
    return error;
  }
  const { code = "", authenticationFailed = false, ...rest } = readLibraryError(error);
  const { serverResponseCode, response, responseText, reason } = rest;
  const detail = [code, serverResponseCode].find((word) => word !== undefined && CODE.test(word));
  const answer = [serverResponseCode, response, responseText, reason].filter(Boolean).join(" ");

  const explained = provider.explainAnswer(answer, authenticationFailed);
  if (explained) {
    return createMailError(explained, detail);
  }
  if (UNREADABLE.test(code)) {
    return createMailError(
      { code: "mail_message_unreadable", message: "This message could not be read." },
      detail,
    );
  }
  if (INSECURE.test(code)) {
    return createMailError(
      {
        code: "mail_not_secure",
        message: `The connection to ${provider.name} is not secure, so Clanki did not send your app password. A virus scanner, company network or VPN may be reading along.`,
      },
      detail,
    );
  }
  return createMailError(
    {
      code: "mail_unreachable",
      message: `Clanki could not reach ${provider.name}. Check your internet connection. Some networks and VPNs block mail programs (port ${provider.port}).`,
    },
    detail,
  );
}
