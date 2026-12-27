import * as Schema from "effect/Schema";

import { strictStruct } from "../schema.ts";

export const desktopUpdateSchema = Schema.Struct({
  /** The version of the installed app. From source it has none. */
  current: Schema.NullOr(Schema.String),
  /** The newer version that is downloaded, and installed when the app starts again. */
  version: Schema.NullOr(Schema.String),
  /** What its release says, as text. */
  notes: Schema.NullOr(Schema.String),
});
export type DesktopUpdate = typeof desktopUpdateSchema.Type;

/** What the server asks the desktop app. */
export const desktopUpdateRequestSchema = strictStruct({
  type: Schema.Literal("update"),
  id: Schema.Int,
  action: Schema.Literals(["check", "install"]),
});
export type DesktopUpdateRequest = typeof desktopUpdateRequestSchema.Type;

export const desktopUpdateReplySchema = Schema.Struct({
  type: Schema.Literal("update"),
  id: Schema.Int,
  state: desktopUpdateSchema,
});
export type DesktopUpdateReply = typeof desktopUpdateReplySchema.Type;
