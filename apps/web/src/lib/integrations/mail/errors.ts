import { z } from "zod";

import { AppError } from "@clanki/contracts/errors";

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
 * The only error that leaves the mail connection. It never carries the original, because that may
 * hold the command with the key, or mail. `detail` is a code for the log.
 */
export class MailError extends AppError {
  readonly problem: MailProblem["code"];
  readonly detail: string | undefined;

  constructor({ code, message }: MailProblem, detail?: string) {
    super(message, code, STATUS[code]);
    this.problem = code;
    this.detail = detail;
  }
}

const text = z.string().optional().catch(undefined);
const libraryErrorSchema = z
  .object({
    code: text,
    authenticationFailed: z.boolean().optional().catch(undefined),
    serverResponseCode: text,
    response: text,
    responseText: text,
    reason: text,
  })
  .catch({});

/** From the parser and the size limits of the library. */
const UNREADABLE = /^(?:ParserError\w*|MAX_IMAP_NESTING_REACHED|\w+TooLarge|TooManyTokens)$/;
/** From OpenSSL, about the certificate or the handshake. */
const INSECURE =
  /^(?:ERR_TLS|ERR_SSL|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|HOSTNAME_MISMATCH|EPROTO)/;
/** Codes are single words. Anything else could be text from elsewhere. */
const CODE = /^\w{1,60}$/;

/** Explains an error of the library, or of the network below it, to the user. */
export function toMailError(error: unknown, provider: MailProvider): MailError {
  if (error instanceof MailError) {
    return error;
  }
  const { code = "", authenticationFailed = false, ...rest } = libraryErrorSchema.parse(error);
  const { serverResponseCode, response, responseText, reason } = rest;
  const detail = [code, serverResponseCode].find((word) => word !== undefined && CODE.test(word));
  const answer = [serverResponseCode, response, responseText, reason].filter(Boolean).join(" ");

  const explained = provider.explainAnswer(answer, authenticationFailed);
  if (explained) {
    return new MailError(explained, detail);
  }
  if (UNREADABLE.test(code)) {
    return new MailError(
      { code: "mail_message_unreadable", message: "This message could not be read." },
      detail,
    );
  }
  if (INSECURE.test(code)) {
    return new MailError(
      {
        code: "mail_not_secure",
        message: `The connection to ${provider.name} is not secure, so Clanki did not send your app password. A virus scanner, company network or VPN may be reading along.`,
      },
      detail,
    );
  }
  return new MailError(
    {
      code: "mail_unreachable",
      message: `Clanki could not reach ${provider.name}. Check your internet connection. Some networks and VPNs block mail programs (port ${provider.port}).`,
    },
    detail,
  );
}
