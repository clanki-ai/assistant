import { eq } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { appSettings } from "@clanki/db/schema";
import { Db } from "@clanki/db/service";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";

const HOUR_MS = 60 * 60_000;

/** Per hour. Many look like an attack. The user has a share that Clanki cannot use up by itself. */
const LOGINS_PER_HOUR = { automatic: 40, user: 20 };

export type LoginKind = keyof typeof LOGINS_PER_HOUR;

const SETTING = "mail-logins";
const timesSchema = Schema.mutable(Schema.Array(Schema.Finite));
const loginsSchema = Schema.Struct({
  automatic: Schema.mutableKey(timesSchema),
  user: Schema.mutableKey(timesSchema),
});

const createLoginLimit = Effect.gen(function* () {
  const { query } = yield* Db;
  let logins: typeof loginsSchema.Type = { automatic: [], user: [] };

  function getWait(by: LoginKind, now: number, count = 1): number {
    // Those in the future are from before the clock was set back.
    const recent = logins[by].filter((time) => time > now - HOUR_MS && time <= now);
    logins[by] = recent;
    const blocking = recent.at(count - 1 - LOGINS_PER_HOUR[by]);
    return blocking === undefined ? 0 : blocking + HOUR_MS - now;
  }

  return {
    getWait,

    /** The count is kept, so that a server that keeps restarting has the same maximum. */
    load: Effect.gen(function* () {
      const rows = yield* query((db) =>
        db.select().from(appSettings).where(eq(appSettings.name, SETTING)),
      );
      logins = parseOrNull(loginsSchema, parseJsonRecord(rows.at(0)?.value ?? "")) ?? logins;
    }),

    take: Effect.fnUntraced(function* (by: LoginKind) {
      const now = yield* Clock.currentTimeMillis;
      if (getWait(by, now) > 0) {
        return false;
      }
      logins[by].push(now);
      const value = JSON.stringify(logins);
      yield* query((db) =>
        db
          .insert(appSettings)
          .values({ name: SETTING, value })
          .onConflictDoUpdate({ target: appSettings.name, set: { value } }),
      );
      return true;
    }),
  };
});

export type LoginLimit = { readonly _: unique symbol };

export const LoginLimit = Context.Service<LoginLimit, Effect.Success<typeof createLoginLimit>>(
  "@clanki/integrations/mail/LoginLimit",
);

export const loginLimitLayer = Layer.effect(LoginLimit, createLoginLimit);
