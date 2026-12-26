import { eq } from "drizzle-orm";
import { z } from "zod";

import { getDb } from "@clanki/db";
import { appSettings } from "@clanki/db/schema";
import { parseJsonRecord } from "@clanki/contracts/zod/json";

const HOUR_MS = 60 * 60_000;

/** Per hour, by Clanki itself and because of what the user does. Many look like an attack. */
const LOGINS_PER_HOUR = { automatic: 40, user: 20 };

export type LoginKind = keyof typeof LOGINS_PER_HOUR;
export type LoginLimit = ReturnType<typeof createLoginLimit>;

const SETTING = "mail-logins";
const timesSchema = z.array(z.number()).catch([]);
const loginsSchema = z.object({ automatic: timesSchema, user: timesSchema });

/**
 * Counts the logins to a mail service. The user, who may have a new key, has a share that Clanki does
 * not use by itself, and cannot use up the rest.
 * The count is in the database too, so that a server that keeps restarting has the same maximum.
 */
export function createLoginLimit(maximum: Partial<typeof LOGINS_PER_HOUR> = {}) {
  const limits = { ...LOGINS_PER_HOUR, ...maximum };
  let logins: z.infer<typeof loginsSchema> = { automatic: [], user: [] };

  /** How long until `count` more may start. 0 when they may now. */
  function getWait(by: LoginKind, count = 1): number {
    const now = Date.now();
    // Those in the future are from before the clock was set back.
    const recent = logins[by].filter((time) => time > now - HOUR_MS && time <= now);
    logins[by] = recent;
    const blocking = recent.at(count - 1 - limits[by]);
    return recent.length + count <= limits[by] || blocking === undefined
      ? 0
      : blocking + HOUR_MS - now;
  }

  return {
    getWait,

    /** Goes on with the count of the previous run. */
    async load(): Promise<void> {
      const rows = await getDb().select().from(appSettings).where(eq(appSettings.name, SETTING));
      logins = loginsSchema.parse(parseJsonRecord(rows.at(0)?.value ?? ""));
    },

    /** Counts a login, unless there were too many. Returns whether it may go on. */
    async take(by: LoginKind): Promise<boolean> {
      if (getWait(by) > 0) {
        return false;
      }
      logins[by].push(Date.now());
      const value = JSON.stringify(logins);
      await getDb()
        .insert(appSettings)
        .values({ name: SETTING, value })
        .onConflictDoUpdate({ target: appSettings.name, set: { value } });
      return true;
    },
  };
}
