import * as Effect from "effect/Effect";

import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { loadSettings, updateSettings } from "#/config/settings.ts";

const getTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// oxlint-disable-next-line node/no-process-env -- not a setting: Node reads its time zone here
const { env } = process;

/** On `globalThis`, because a dev-server reload would otherwise take what the owner chose for it. */
const holder = globalThis as typeof globalThis & {
  clankiOwnTimeZone?: { variable: string | undefined; name: string };
};
holder.clankiOwnTimeZone ??= { variable: env.TZ, name: getTimeZone() };
const own = holder.clankiOwnTimeZone;

/** For this whole process, so that everything which asks for the time zone gets the same one. */
function apply(chosen: string | null): void {
  const variable = chosen ?? own.variable;
  if (variable === undefined) {
    delete env.TZ;
  } else {
    env.TZ = variable;
  }
}

export const loadTimeZone = Effect.map(loadSettings, ({ timeZone: chosen }) => ({
  chosen,
  automatic: chosen === null ? getTimeZone() : own.name,
}));

export const applyTimeZone = Effect.map(loadSettings, ({ timeZone }) => apply(timeZone));

export const chooseTimeZone = (timeZone: string | null) =>
  Effect.andThen(
    updateSettings((settings) => ({ ...settings, timeZone })),
    Effect.sync(() => {
      apply(timeZone);
      announce([topics.timeZone]);
    }),
  );
