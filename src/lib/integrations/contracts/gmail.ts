import type { IntegrationContract } from "./types.ts";

export const gmailContract: IntegrationContract = {
  type: "gmail",
  version: 2,
  entities: [
    {
      name: "email",
      columns: [
        { name: "subject", type: "text", required: true },
        { name: "sender_email", type: "text", required: true },
        { name: "snippet", type: "text", required: false },
        { name: "body_text", type: "text", required: false },
        { name: "body_html", type: "text", required: false },
        { name: "received_at", type: "integer", required: true },
      ],
    },
    {
      name: "person",
      columns: [
        { name: "email", type: "text", required: true },
        { name: "name", type: "text", required: false },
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
