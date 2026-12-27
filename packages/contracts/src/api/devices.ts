import * as Schema from "effect/Schema";

export const deviceSchema = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["desktop", "browser", "app"]),
  device: Schema.NullOr(Schema.String),
  createdAt: Schema.DateFromString,
  lastUsedAt: Schema.DateFromString,
  isCurrent: Schema.Boolean,
});
export type Device = typeof deviceSchema.Type;

/** Whether this phone gets notifications. */
export const notificationsSchema = Schema.Struct({ isOn: Schema.Boolean });
/** The name that Expo gives to the app on one phone. */
export const pushTokenSchema = Schema.Struct({
  token: Schema.String.check(Schema.isPattern(/^Expo(?:nent)?PushToken\[[\w-]{1,200}\]$/)),
});

export const pairingLinkSchema = Schema.Struct({
  id: Schema.String,
  href: Schema.String,
  expiresAt: Schema.DateFromString,
});
export type PairingLink = typeof pairingLinkSchema.Type;
