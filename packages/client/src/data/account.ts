import * as Effect from "effect/Effect";

import {
  connectAccountApi,
  connectApi,
  deviceApi,
  devicesApi,
  pairingLinkApi,
  pairingLinksApi,
  phoneAddressApi,
  tailscaleApi,
} from "@clanki/contracts/api/endpoints";
import type { Device } from "@clanki/contracts/api/devices";

import { defineQuery, invalidate, reload, show, update } from "../cache.ts";
import { request } from "../request.ts";

export const getDeviceName = ({ kind, device }: Device) =>
  kind === "desktop" ? "Desktop app" : (device ?? "Browser");

export const devicesQuery = defineQuery(() => ({
  load: request(devicesApi, "GET"),
  staleAfter: 0,
}));

export const reloadDevices = reload(devicesQuery());

export const newDevicesQuery = defineQuery(() => ({
  load: request(devicesApi, "GET").pipe(Effect.tap((devices) => show(devicesQuery(), devices))),
  staleAfter: 0,
  refreshEvery: () => "2 seconds",
}));

/** The device can be gone already, so this loads the list again also when the server refuses. */
export const removeDevice = (id: string) =>
  request(deviceApi, "DELETE", { params: { id } }).pipe(
    Effect.andThen(
      update(devicesQuery(), (devices) => devices.filter((device) => device.id !== id)),
    ),
    Effect.ensuring(invalidate(devicesQuery())),
  );

export const phoneAccessQuery = defineQuery(() => ({
  load: request(phoneAddressApi, "GET"),
}));

// The server refuses the rest to all but the desktop app.

export const savePhoneAddress = (address: string | null) =>
  request(phoneAddressApi, "PUT", { body: { address } }).pipe(
    Effect.tap((access) => show(phoneAccessQuery(), access)),
  );

/** Starts Tailscale on the computer when the switch is on, so not more often than needed. */
export const tailscaleQuery = defineQuery(() => ({
  // The check can have changed the address.
  load: request(tailscaleApi, "GET").pipe(Effect.tap(() => invalidate(phoneAccessQuery()))),
  refreshOnReturn: false,
}));

export const checkTailscale = invalidate(tailscaleQuery());

export const switchTailscale = Effect.fnUntraced(function* (isOn: boolean) {
  const state = yield* request(tailscaleApi, "PUT", { body: { isOn } });
  yield* show(tailscaleQuery(), state);
  yield* invalidate(phoneAccessQuery());
});

/** The server connects to the relay after its answer, and again after a break. */
export const connectQuery = defineQuery(() => ({
  load: request(connectApi, "GET"),
  refreshEvery: ({ isOn }) => (isOn ? "2 seconds" : null),
}));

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

export const createPairingLink = request(pairingLinksApi, "POST");

/** Has to arrive also when the page is gone. */
export const deletePairingLink = (id: string) =>
  request(pairingLinkApi, "DELETE", { params: { id }, keepalive: true });
