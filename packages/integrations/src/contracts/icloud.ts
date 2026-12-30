import type { IntegrationContract } from "./types.ts";

export const icloudEventsContract: IntegrationContract = {
  id: "icloud",
  version: 1,
  table: {
    name: "event",
    description:
      "Events of the calendars in iCloud, as of the last sync, up to a year ahead. One row for each time that a repeating event takes place.",
    columns: [
      // First, because the pages of the data name a row by its first text.
      { name: "title", type: "text", required: false, description: "What the event is called" },
      {
        name: "starts_at",
        type: "integer",
        required: true,
        description:
          "When it starts, in milliseconds since 1970 (UTC). For an event of whole days, midnight in the time zone of the computer that runs Clanki",
      },
      {
        name: "ends_at",
        type: "integer",
        required: true,
        description:
          "When it ends, in milliseconds since 1970 (UTC). For an event of whole days, the midnight after the last day",
      },
      {
        name: "is_all_day",
        type: "boolean",
        required: true,
        description: "Whether it takes whole days, without a time",
      },
      {
        name: "location",
        type: "text",
        required: false,
        description: "Where it is, such as an address, a room or a link to a video call",
      },
      {
        name: "calendar",
        type: "text",
        required: true,
        description: "The name of the calendar that the event is in",
      },
      {
        name: "description",
        type: "text",
        required: false,
        description: "The notes of the event, which can contain HTML",
      },
    ],
  },
  indexes: [],
};

export const icloudContactsContract: IntegrationContract = {
  id: "icloud_contacts",
  version: 1,
  table: {
    name: "contact",
    description:
      "People and companies from the contacts in iCloud, as of the last sync. One row for each contact.",
    columns: [
      {
        name: "name",
        type: "text",
        required: false,
        description: "The full name, or that of the company when the contact is a company",
      },
      { name: "company", type: "text", required: false, description: "Where the person works" },
      { name: "job_title", type: "text", required: false, description: "The job of the person" },
      {
        name: "emails",
        type: "text",
        required: false,
        description: "The email addresses, in lowercase, each on its own line",
      },
      {
        name: "phones",
        type: "text",
        required: false,
        description:
          "The phone numbers, each on its own line, as the user typed them: with or without spaces and country code",
      },
      {
        name: "addresses",
        type: "text",
        required: false,
        description: "The postal addresses, each on its own line",
      },
      {
        name: "birthday",
        type: "date",
        required: false,
        description: "The day of birth. The year 1604 means that the year is not known",
      },
      { name: "notes", type: "text", required: false, description: "What the user wrote down" },
    ],
  },
  indexes: [],
};
