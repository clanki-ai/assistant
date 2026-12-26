import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { trimmed } from "../schema.ts";

/** Other devices cannot open these over HTTPS. */
const LOCAL_NAME = /^(?:[\d.]+|\[.*\]|[^.]+\.?|.+\.localhost\.?)$/;

export const phoneAddressSchema = trimmed({ maxLength: 300 }).pipe(
  Schema.decode(
    SchemaTransformation.transformEffect({
      decode: (text, options) => {
        const url = URL.parse(text.includes("://") ? text : `https://${text}`);
        return url?.protocol !== "https:" || LOCAL_NAME.test(url.hostname)
          ? Effect.fail(
              new SchemaIssue.InvalidValue(
                {
                  message:
                    "Enter an address that starts with https://, such as https://mac.example.ts.net",
                },
                text,
                options,
              ),
            )
          : Effect.succeed(url.origin);
      },
      encode: (origin) => Effect.succeed(origin),
    }),
  ),
);

export const phoneAccessSchema = Schema.Struct({
  address: Schema.NullOr(Schema.String),
  port: Schema.Finite,
});
export const savePhoneAddressSchema = Schema.Struct({
  address: Schema.NullOr(phoneAddressSchema),
});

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
