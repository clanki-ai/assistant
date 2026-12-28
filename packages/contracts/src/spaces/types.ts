import * as Schema from "effect/Schema";

import { appSummarySchema } from "../apps/types.ts";
import { strictStruct, trimmed } from "../schema.ts";

/** Of a space or a member, as the owner types it. */
export const spaceNameSchema = strictStruct({ name: trimmed({ minLength: 1, maxLength: 100 }) });

const memberSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** Null when none of their devices has access: they did not open the link yet, or not for a long time. */
  lastUsedAt: Schema.NullOr(Schema.DateFromString),
  /** Until when the link that nobody has used yet works. Null when there is none. */
  invitedUntil: Schema.NullOr(Schema.DateFromString),
});

/** What the owner shares, and with whom. A table or an app is in one space at most. */
export const spaceSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** The names of the entities. */
  tables: Schema.Array(Schema.String),
  apps: Schema.Array(appSummarySchema),
  members: Schema.Array(memberSchema),
});

export const inviteSchema = Schema.Struct({
  member: memberSchema,
  /** The link for them, which only this answer has. */
  href: Schema.String,
});

export type Member = typeof memberSchema.Type;
export type Space = typeof spaceSchema.Type;
