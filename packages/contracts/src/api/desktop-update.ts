import * as Schema from "effect/Schema";

import { strictStruct } from "../schema.ts";

export const desktopUpdateSchema = Schema.Struct({
  /** The installed version. From source it has none. */
  current: Schema.NullOr(Schema.String),
  /** The newer version that is downloaded, and installed when Clanki starts again. */
  version: Schema.NullOr(Schema.String),
  /** What its release says, as text with only `**bold**`. */
  notes: Schema.NullOr(Schema.String),
  /** When it was released. Older launchers do not say. */
  releasedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  /** Whether the last update went back to `current`. Only a server without the desktop app can. */
  hasFailed: Schema.optionalKey(Schema.Boolean),
  /** Whether it looks for a newer version now, or downloads one. Older launchers do not say. */
  isLooking: Schema.optionalKey(Schema.Boolean),
  /** Whether it installs new versions at night. Only a server without the desktop app can. */
  isAutomatic: Schema.optionalKey(Schema.Boolean),
});
export type DesktopUpdate = typeof desktopUpdateSchema.Type;

export const switchAutomaticUpdatesSchema = strictStruct({ isAutomatic: Schema.Boolean });

/**
 * What the server asks the desktop app, or the launcher of a server without it. That launcher can be
 * older than the server, so it must keep understanding this.
 */
export const desktopUpdateRequestSchema = strictStruct({
  type: Schema.Literal("update"),
  id: Schema.Int,
  action: Schema.Literals(["check", "install"]),
});
export type DesktopUpdateRequest = typeof desktopUpdateRequestSchema.Type;

/** Has no reply, because older launchers ignore it. */
export const lookForUpdateSchema = strictStruct({ type: Schema.Literal("look-for-update") });
export type LookForUpdate = typeof lookForUpdateSchema.Type;

export const desktopUpdateReplySchema = Schema.Struct({
  type: Schema.Literal("update"),
  id: Schema.Int,
  state: desktopUpdateSchema,
});
export type DesktopUpdateReply = typeof desktopUpdateReplySchema.Type;
