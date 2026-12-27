import PostalMime, { type Email } from "postal-mime";

import type { MailMessage, MailSource, MessagePart } from "./connection.ts";
import { previewHtml } from "./html-text.ts";

/** Nobody writes these by hand, so what exceeds them is there to cause trouble. */
const MAX_PARTS = 1_000;
const MAX_SUBJECT_LENGTH = 1_000;
const MAX_ADDRESS_LENGTH = 320;
const SNIPPET_LENGTH = 200;

const LIMITS = { maxHeadersSize: 512 * 1024, maxNestingDepth: 1, maxPartCount: 1 };
const SOURCE_LIMITS = { ...LIMITS, maxNestingDepth: 50, maxPartCount: MAX_PARTS };

/** Raise this when messages that were refused before may be readable now. */
export const READER_VERSION = 1;

/** The source of the message has more in it than is read. */
export class RefusedMessageError extends Error {}

export type TextPart = { path: string; type: "text/plain" | "text/html"; part: MessagePart };

/** Files that were attached are never read, not even when they are text. */
function isAttachment({ disposition, dispositionParameters, parameters }: MessagePart): boolean {
  return (
    disposition?.toLowerCase() === "attachment" ||
    dispositionParameters?.filename !== undefined ||
    parameters?.name !== undefined
  );
}

/** Picks what to download: the longest plain text and the longest HTML in the message. */
export function chooseTextParts(structure: MessagePart): TextPart[] {
  const longest = new Map<string, TextPart>();
  const queue = [structure];
  // This also visits the parts that are added on the way.
  for (const [index, part] of queue.entries()) {
    if (index >= MAX_PARTS) {
      break;
    }
    const type = part.type.toLowerCase();
    if (type === "message/rfc822") {
      // An attached email has a text of its own.
      continue;
    }
    queue.push(...(part.childNodes ?? []).slice(0, MAX_PARTS));

    if ((type !== "text/plain" && type !== "text/html") || isAttachment(part)) {
      continue;
    }
    const size = part.size ?? 0;
    if (size > 0 && size > (longest.get(type)?.part.size ?? 0)) {
      // A message without parts has its text at 1.
      longest.set(type, { path: part.part ?? "1", type, part });
    }
  }
  return [...longest.values()];
}

const emptyToNull = (text = "") => (text === "" ? null : text);

/** Undoes the encoding and character set of a part. */
async function decodePart({ part, type }: TextPart, content: Buffer) {
  // The decoder reads messages, so this makes one of the part. Both values come from the sender,
  // so only what cannot start a new header line is passed on.
  const charset = /^[\w.:+-]{1,40}$/.exec(part.parameters?.charset ?? "")?.[0] ?? "utf-8";
  const encoding = /^[\w-]{1,20}$/.exec(part.encoding ?? "")?.[0] ?? "7bit";
  const header = `Content-Type: ${type}; charset="${charset}"\r\nContent-Transfer-Encoding: ${encoding}\r\n\r\n`;
  const message = Buffer.concat([Buffer.from(header), content]);
  const { text, html } = await PostalMime.parse(message, LIMITS);
  return emptyToNull(type === "text/plain" ? text : html);
}

/** Newsletters fill the preview with characters that take no space. */
const INVISIBLE = /\u034F|[\u00AD\u200B-\u200F\u2060\uFEFF]/g;

function makeSnippet(text: string): string | null {
  const start = text.slice(0, 20 * SNIPPET_LENGTH).replaceAll(INVISIBLE, "");
  return emptyToNull(start.replaceAll(/\s+/g, " ").trim().slice(0, SNIPPET_LENGTH).trim());
}

/**
 * Makes the row of the `email` entity, as the contract of the integration describes it. Nothing
 * in it is safe to show as HTML or to follow: all of it was written by whoever sent the message.
 */
function makeRow(
  { subject, from }: Pick<Email, "subject" | "from">,
  receivedAt: Date,
  bodyText: string | null,
  bodyHtml: string | null,
) {
  const address = (from?.address ?? from?.group.at(0)?.address)?.trim().toLowerCase();
  return {
    subject: emptyToNull(subject?.trim().slice(0, MAX_SUBJECT_LENGTH)) ?? "(no subject)",
    sender_email: emptyToNull(address?.slice(0, MAX_ADDRESS_LENGTH)) ?? "unknown@invalid",
    snippet: makeSnippet(bodyText ?? previewHtml(bodyHtml ?? "", 20 * SNIPPET_LENGTH)),
    body_text: bodyText,
    body_html: bodyHtml,
    received_at: receivedAt.getTime(),
  };
}

export type EmailRow = ReturnType<typeof makeRow>;

export async function toEmailRow(
  { header, receivedAt }: Pick<MailMessage, "header" | "receivedAt">,
  parts: Array<{ chosen: TextPart; content: Buffer }>,
): Promise<EmailRow> {
  const headers = await PostalMime.parse(Buffer.concat([header, Buffer.from("\r\n\r\n")]), LIMITS);
  let bodyText: string | null = null;
  let bodyHtml: string | null = null;
  for (const { chosen, content } of parts) {
    const decoded = await decodePart(chosen, content);
    if (chosen.type === "text/plain") {
      bodyText = decoded;
    } else {
      bodyHtml = decoded;
    }
  }
  return makeRow(headers, receivedAt, bodyText, bodyHtml);
}

/** From a whole message, or the start of a long one. */
export async function sourceToEmailRow({ source, receivedAt }: MailSource): Promise<EmailRow> {
  const email = await PostalMime.parse(source, SOURCE_LIMITS).catch((error: unknown) => {
    throw new RefusedMessageError("The message has too many parts", { cause: error });
  });
  return makeRow(email, receivedAt, emptyToNull(email.text), emptyToNull(email.html));
}
