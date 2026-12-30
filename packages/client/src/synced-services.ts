import { gmail } from "@clanki/contracts/integrations/mail/provider";
import type { ServiceGroup } from "@clanki/contracts/integrations/mcp-catalog";
import type { IntegrationType } from "@clanki/contracts/integrations/types";

import { connectGmail, connectIcloud } from "./data/integrations.ts";

/** A service that Clanki imports from with an app password. */
export type SyncedServiceInfo = {
  type: IntegrationType;
  group: ServiceGroup;
  name: string;
  vendor: string;
  summary: string;
  description: string;
  /** What it imports, in the middle of a sentence. */
  content: string;
  accountLabel: string;
  addressLabel: string;
  addressExample: string;
  password: {
    name: string;
    url: string;
    example: string;
    steps: string;
    /** For when the page of the vendor does not offer it. */
    help: { problem: string; url: string; action: string; note?: string };
    /** What the password allows, and what Clanki does with it. */
    access: string;
  };
  afterDisconnect: string;
  connect: typeof connectGmail;
};

export const syncedServices: SyncedServiceInfo[] = [
  {
    type: "gmail",
    group: "schedule",
    name: "Gmail",
    vendor: "Google",
    summary: "Imports your newest mail",
    description: "Imports your newest mail, without attachments.",
    content: "mail",
    accountLabel: "Mailbox",
    addressLabel: "Your Gmail address",
    addressExample: "ada@gmail.com",
    password: {
      name: "app password",
      url: gmail.keyUrl,
      example: "16 letters, with or without spaces",
      steps: "Type a name, such as Clanki, choose Create, and copy the 16 letters.",
      help: {
        problem: "If Google says that the setting is not available,",
        url: "https://myaccount.google.com/signinoptions/two-step-verification",
        action: "turn on 2-Step Verification",
        note: "A work or school account may not allow it.",
      },
      access: "An app password gives full access to your mail, but Clanki only reads it.",
    },
    afterDisconnect: "Imported mail stays.",
    connect: connectGmail,
  },
  {
    type: "icloud",
    group: "schedule",
    name: "iCloud Calendar",
    vendor: "Apple",
    summary: "Imports your events",
    description:
      "Imports the events of your iCloud calendars, up to a year ahead. Clanki can also add, change and delete events, but only after you approve.",
    content: "events",
    accountLabel: "Apple Account",
    addressLabel: "The email address of your Apple Account",
    addressExample: "ada@icloud.com",
    password: {
      name: "app-specific password",
      url: "https://account.apple.com",
      example: "xxxx-xxxx-xxxx-xxxx",
      steps:
        "Sign in. Under Sign-In and Security, choose App-Specific Passwords, make one with a name, such as Clanki, and copy it.",
      help: {
        problem: "If you do not see that choice,",
        url: "https://support.apple.com/102660",
        action: "turn on two-factor authentication",
      },
      access:
        "An app-specific password gives access to your iCloud mail, contacts and calendars. Clanki uses only your calendars, and asks you before it changes an event.",
    },
    afterDisconnect: "The imported events are deleted from Clanki, but stay in iCloud.",
    connect: connectIcloud,
  },
];
