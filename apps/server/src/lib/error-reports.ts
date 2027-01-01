import * as Effect from "effect/Effect";

import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { getConfig } from "#/config/index.ts";
import { loadSettings, updateSettings } from "#/config/settings.ts";

const TIMEOUT_MS = 10_000;

export const loadErrorReports = Effect.map(loadSettings, ({ errorReports }) => ({
  dsn: getConfig().sentry.dsn ?? null,
  isOn: errorReports,
}));

export const switchErrorReports = (isOn: boolean) =>
  Effect.andThen(
    updateSettings((settings) => ({ ...settings, errorReports: isOn })),
    Effect.sync(() => announce([topics.errorReports])),
  );

/** A DSN is the address of a project, with its public key as the user name. */
function getEnvelopeUrl(dsn: string): URL {
  const { origin, pathname, username } = new URL(dsn);
  const project = pathname.lastIndexOf("/");
  const url = new URL(
    `${pathname.slice(0, project)}/api${pathname.slice(project)}/envelope/`,
    origin,
  );
  url.search = new URLSearchParams({ sentry_key: username, sentry_version: "7" }).toString();
  return url;
}

/** For the web app, which reaches only this server. */
export const passOnErrorReport = Effect.fnUntraced(function* (envelope: string) {
  const { dsn, isOn } = yield* loadErrorReports;
  if (dsn === null || isOn !== true) {
    return;
  }
  const sending = { method: "POST", body: envelope, signal: AbortSignal.timeout(TIMEOUT_MS) };
  yield* Effect.promise(() =>
    fetch(getEnvelopeUrl(dsn), sending).then(
      () => undefined,
      // Without a connection there is nobody to tell.
      () => undefined,
    ),
  );
});
