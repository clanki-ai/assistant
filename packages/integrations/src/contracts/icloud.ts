import type { IntegrationContract } from "./types.ts";

export const icloudContract: IntegrationContract = {
  type: "icloud",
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
