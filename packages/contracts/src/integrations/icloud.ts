import * as Schema from "effect/Schema";

import { nonEmptyStringSchema, trimmed } from "../schema.ts";
import { emailAddress } from "./mail/types.ts";

/** Apple shows it as four groups with a hyphen between them. */
const APP_PASSWORD = /^(?:[a-z]{4}[\s-]*){4}$/i;

export const connectIcloudSchema = Schema.Struct({
  type: Schema.Literal("icloud"),
  address: emailAddress("ada@icloud.com"),
  key: trimmed({ maxLength: 200 }).check(
    Schema.isPattern(APP_PASSWORD, {
      message:
        "An app-specific password has 16 letters, in four groups of four. Your normal password does not work here.",
    }),
  ),
});

export type ConnectIcloudInput = typeof connectIcloudSchema.Type;

export const icloudCalendarSchema = Schema.Struct({
  /** Its address at Apple, which stays the same when its name changes. */
  url: Schema.String,
  name: Schema.String,
  isSynced: Schema.Boolean,
});

export const chooseCalendarSchema = Schema.Struct({
  url: nonEmptyStringSchema,
  isSynced: Schema.Boolean,
});

export type IcloudCalendar = typeof icloudCalendarSchema.Type;
export type ChooseCalendarInput = typeof chooseCalendarSchema.Type;

/** What the user wants from iCloud. */
export const icloudPartsSchema = Schema.Struct({
  calendars: Schema.Boolean,
  contacts: Schema.Boolean,
});

export const chooseIcloudPartSchema = Schema.Struct({
  part: Schema.Literals(["calendars", "contacts"]),
  isSynced: Schema.Boolean,
});

export type IcloudParts = typeof icloudPartsSchema.Type;
export type ChooseIcloudPartInput = typeof chooseIcloudPartSchema.Type;
