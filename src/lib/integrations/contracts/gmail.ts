import type { IntegrationContract } from "./types.ts";

export const gmailContract: IntegrationContract = {
  type: "gmail",
  version: 2,
  entities: [
    {
      name: "email",
      description: "An email message synced from the connected Gmail account.",
      columns: [
        { name: "subject", type: "text", required: true, description: "The email's subject line." },
        {
          name: "sender_email",
          type: "text",
          required: true,
          description: "Email address the message was sent from.",
        },
        {
          name: "snippet",
          type: "text",
          required: false,
          description: "Short preview snippet of the message body.",
        },
        {
          name: "body_text",
          type: "text",
          required: false,
          description: "Plain-text version of the email body.",
        },
        {
          name: "body_html",
          type: "text",
          required: false,
          description: "HTML version of the email body.",
        },
        {
          name: "received_at",
          type: "integer",
          required: true,
          description: "Unix timestamp (ms) for when the email was received.",
        },
      ],
    },
    {
      name: "person",
      description: "A person derived from email correspondents in the connected Gmail account.",
      columns: [
        {
          name: "email",
          type: "text",
          required: true,
          description: "The person's email address (unique identifier).",
        },
        {
          name: "name",
          type: "text",
          required: false,
          description: "The person's display name, when known.",
        },
      ],
    },
  ],
  links: [{ source: "email", target: "person", linkName: "sender" }],
  mappings: [
    {
      externalKind: "message",
      targetEntity: "email",
      fieldMap: {
        subject: "subject",
        from: "sender_email",
        snippet: "snippet",
        bodyText: "body_text",
        bodyHtml: "body_html",
        internalDate: "received_at",
      },
      linkRules: [
        {
          linkName: "sender",
          targetEntity: "person",
          matchOn: "email",
        },
      ],
    },
  ],
};
