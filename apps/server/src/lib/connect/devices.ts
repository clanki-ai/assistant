import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { appSettings } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

const isSetting = eq(appSettings.name, "connect");

export const isConnectOn = Effect.map(
  query((db) => db.$count(appSettings, isSetting)),
  (count) => count > 0,
);

export const saveConnect = (isOn: boolean) =>
  query(async (db) => {
    await (isOn
      ? db.insert(appSettings).values({ name: "connect", value: "on" }).onConflictDoNothing()
      : db.delete(appSettings).where(isSetting));
    announce([topics.connect]);
  });
