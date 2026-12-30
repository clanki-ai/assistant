import { gmail } from "@clanki/contracts/integrations/mail/provider";
import type { IcloudParts } from "@clanki/contracts/integrations/icloud";
import type { IntegrationType } from "@clanki/contracts/integrations/types";

import { connectGmail, connectIcloud } from "./data/integrations.ts";

/** A service that Clanki imports from with an app password. */
export type SyncedServiceInfo = {
  type: IntegrationType;
  name: string;
  vendor: string;
  summary: string;
  description: string;
  /** What it imports, in the middle of a sentence. */
  content: string;
  /** What the tables that it fills have in `managedBy`. */
  tables: string[];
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
    name: "Gmail",
    vendor: "Google",
    summary: "Imports your newest mail",
    description: "Imports your newest mail, without attachments.",
    content: "mail",
    tables: ["gmail"],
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
    name: "iCloud",
    vendor: "Apple",
    summary: "Imports your events and contacts",
    description:
      "Imports your contacts, and the events of your calendars up to a year ahead. Clanki can also add, change and delete events, but only after you approve.",
    content: "iCloud data",
    tables: ["icloud", "icloud_contacts"],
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
        "An app-specific password gives access to your iCloud mail, contacts and calendars. Clanki does not use your mail, only reads your contacts, and asks you before it changes an event.",
    },
    afterDisconnect:
      "The imported events and contacts are deleted from Clanki, but stay in iCloud.",
    connect: connectIcloud,
  },
];

export type IcloudPartInfo = { part: keyof IcloudParts; title: string; description: string };

export const icloudParts: IcloudPartInfo[] = [
  {
    part: "calendars",
    title: "Calendars",
    description: "Clanki can also change events, after you approve.",
  },
  { part: "contacts", title: "Contacts", description: "Clanki only reads them." },
];
