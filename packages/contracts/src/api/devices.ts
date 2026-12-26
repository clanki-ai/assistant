import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { trimmed } from "../schema.ts";

/** An IP address or a name without a dot, which other devices cannot open over HTTPS. */
const LOCAL_NAME = /^(?:[\d.]+|\[.*\]|[^.]+\.?|.+\.localhost\.?)$/;

/** Where phones find this Clanki, as an origin. People may leave out the `https://`. */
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

/** `port` is what `tailscale serve` has to lead to. */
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

export const pairingLinkSchema = Schema.Struct({
  id: Schema.String,
  href: Schema.String,
  expiresAt: Schema.DateFromString,
});
export type PairingLink = typeof pairingLinkSchema.Type;
