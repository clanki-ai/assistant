import type { IntegrationContract } from "./types.ts";

export const gmailContract: IntegrationContract = {
  type: "gmail",
  version: 6,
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
        description:
          "The message as plain text. When the sender sent only HTML, Clanki made it from that, with the address of each link in brackets after its text",
      },
      {
        name: "body_html",
        type: "text",
        required: false,
        description:
          "The message as HTML, often very long and mostly layout. Use body_text to read it",
      },
      {
        name: "received_at",
        type: "datetime",
        required: true,
        description: "The moment it arrived. SQL gives it in milliseconds since 1970 (UTC)",
      },
    ],
  },
  // For the newest mail. The bodies come before it in a row, so a scan reads past all of them.
  indexes: ["received_at"],
};
