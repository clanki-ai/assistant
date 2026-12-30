import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import {
  connectAccountApi,
  connectApi,
  deviceApi,
  desktopUpdateApi,
  devicesApi,
  diskSpaceApi,
  lookForUpdateApi,
  pairingLinkApi,
  pairingLinksApi,
  tailscaleApi,
} from "@clanki/contracts/api/endpoints";
import type { DesktopUpdate } from "@clanki/contracts/api/desktop-update";
import type { Device, PairingLink } from "@clanki/contracts/api/devices";

import {
  type ClientServices,
  defineQuery,
  invalidate,
  type Query,
  show,
  update,
} from "../cache.ts";
import { type ClientError, Refused, Unreachable } from "../errors.ts";
import { request } from "../request.ts";

export const getDeviceName = ({ kind, device }: Device) =>
  kind === "desktop" ? "Desktop app" : (device ?? "Browser");

export const devicesQuery = defineQuery(() => ({ load: request(devicesApi, "GET") }));

/** The device can be gone already, so this loads the list again also when the server refuses. */
export const removeDevice = (id: string) =>
  request(deviceApi, "DELETE", { params: { id } }).pipe(
    Effect.andThen(
      update(devicesQuery(), (devices) => devices.filter((device) => device.id !== id)),
    ),
    Effect.ensuring(invalidate(devicesQuery())),
  );

// The server refuses these to all but the desktop app on its own computer, up to those of pairing links.

/** Starts Tailscale on the computer when the switch is on, so not more often than needed. */
export const tailscaleQuery = defineQuery(() => ({
  load: request(tailscaleApi, "GET"),
  refreshOnReturn: false,
}));

export const switchTailscale = (isOn: boolean) =>
  request(tailscaleApi, "PUT", { body: { isOn } }).pipe(
    Effect.tap((state) => show(tailscaleQuery(), state)),
  );

export const connectQuery = defineQuery(() => ({ load: request(connectApi, "GET") }));

export const switchConnect = (isOn: boolean) =>
  request(connectApi, "PUT", { body: { isOn } }).pipe(
    Effect.tap((state) => show(connectQuery(), state)),
  );

/** The email address of the account that the relay knows this computer by. */
export const connectAccountQuery = defineQuery(() => ({
  load: request(connectAccountApi, "GET"),
  staleAfter: 0,
}));

/** The answer has the address to open in a browser. */
export const signInToConnect = request(connectAccountApi, "POST").pipe(
  Effect.tap((state) => show(connectQuery(), state)),
);

export const disconnectFromAccount = request(connectAccountApi, "DELETE").pipe(
  Effect.tap((state) => show(connectQuery(), state)),
);

export const createPairingLink = request(pairingLinksApi, "POST").pipe(
  Effect.catchTag("Refused", (error) =>
    Effect.fail(
      // Up to 0.1.9, only the desktop app on the computer of Clanki could do this.
      error.code === "forbidden"
        ? new Refused({
            code: error.code,
            message: "Update Clanki on the computer that runs it first.",
          })
        : error,
    ),
  ),
);

/** A link of Connect has an address of its own kind, and the other device then needs nothing else. */
export const usesTailscale = ({ href }: PairingLink) => new URL(href).protocol === "https:";

/** Has to arrive also when the page is gone. */
export const deletePairingLink = (id: string) =>
  request(pairingLinkApi, "DELETE", { params: { id }, keepalive: true });

/** Connect allows few devices, and an unused link counts as one. */
export const replacePairingLink = (previous: PairingLink | null) =>
  previous ? Effect.andThen(deletePairingLink(previous.id), createPairingLink) : createPairingLink;

const ASK_AGAIN_AFTER = "3 seconds";

/**
 * The computer looks for updates itself. This only asks whether one is ready, which the phone app
 * may do too.
 */
export const desktopUpdateQuery = defineQuery(() => ({
  load: request(desktopUpdateApi, "GET"),
  refreshEvery: "1 minute",
}));

type Asking = Effect.Effect<DesktopUpdate | null, ClientError, ClientServices>;

/** Shows in `query` what `look` started, until that is done. `query` has the errors. */
export const followLook = (query: Query<DesktopUpdate | null>, look: Asking, check: Asking) =>
  Effect.gen(function* () {
    let state = yield* look;
    yield* show(query, state);
    while (state?.isLooking) {
      yield* Effect.sleep(ASK_AGAIN_AFTER);
      state = yield* check;
      yield* show(query, state);
    }
    return null;
  }).pipe(
    // Also a server or an app from before it could look.
    Effect.catchTag(["Unreachable", "Refused"], () => Effect.succeed(null)),
  );

/** Has the computer look for a newer version now. Only for a screen about versions. */
export const lookForUpdateQuery = defineQuery(() => ({
  load: followLook(
    desktopUpdateQuery(),
    request(lookForUpdateApi, "POST"),
    request(desktopUpdateApi, "GET"),
  ),
}));

/** Null for a server from before it could tell. */
export const diskSpaceQuery = defineQuery(() => ({
  load: request(diskSpaceApi, "GET").pipe(
    Effect.catchTag("Refused", (error) =>
      error.code === "not_found" ? Effect.succeed(null) : Effect.fail(error),
    ),
  ),
  refreshEvery: "1 minute",
}));

const installDesktopUpdate = request(desktopUpdateApi, "POST");

export const switchAutomaticUpdates = (isAutomatic: boolean) =>
  request(desktopUpdateApi, "PUT", { body: { isAutomatic } }).pipe(
    Effect.tap((state) => show(desktopUpdateQuery(), state)),
  );

/** Installing has taken more than a minute on a Mac. */
const LONGEST_UPDATE_MS = 3 * 60_000;

/**
 * Ends once the new version answers, or the old one with `hasFailed`. The desktop app closes before that
 * when the server is its own.
 */
export const updateComputer = Effect.gen(function* () {
  const before = yield* installDesktopUpdate;
  yield* show(desktopUpdateQuery(), before);
  if (!before?.version) {
    return;
  }
  const startedAt = yield* Clock.currentTimeMillis;
  // The clock is read after asking, because a phone that slept comes back long after the time is up.
  do {
    yield* Effect.sleep(ASK_AGAIN_AFTER);
    const now = yield* request(desktopUpdateApi, "GET").pipe(
      // A server that is stopping can still refuse.
      Effect.catchTag(["Unreachable", "Refused"], () => Effect.succeed(null)),
    );
    if (now && (now.current !== before.current || now.hasFailed)) {
      yield* show(desktopUpdateQuery(), now);
      return;
    }
  } while ((yield* Clock.currentTimeMillis) - startedAt < LONGEST_UPDATE_MS);
  return yield* Effect.fail(
    new Unreachable({
      message: "Clanki has not come back yet. If this takes long, look at it on your computer.",
    }),
  );
});
