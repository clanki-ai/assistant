import type { IntegrationContract } from "./types.ts";

/** Migration 0032 wrote the same descriptions for the mailboxes from before. */
export const gmailContract: IntegrationContract = {
  type: "gmail",
  version: 4,
  table: {
    name: "email",
    description: "Mail from the connected mailbox, as of the last sync. One row for each message.",
    columns: [
      { name: "subject", type: "text", required: true, description: "The subject line" },
      {
        name: "sender_email",
        type: "text",
        required: true,
        description: "The address of the sender, in lowercase",
      },
      {
        name: "snippet",
        type: "text",
        required: false,
        description: "The start of the text, for a preview",
      },
      {
        name: "body_text",
        type: "text",
        required: false,
        description: "The message as plain text. Empty when the sender sent only HTML",
      },
      {
        name: "body_html",
        type: "text",
        required: false,
        description: "The message as HTML, often very long. Use body_text when it is not empty",
      },
      {
        name: "received_at",
        type: "integer",
        required: true,
        description: "When it arrived, in milliseconds since 1970 (UTC)",
      },
    ],
  },
  // For the newest mail. The bodies come before it in a row, so a scan reads past all of them.
  indexes: ["received_at"],
};
