import * as Effect from "effect/Effect";

import {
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

/** Everything that has access. */
export const devicesQuery = defineQuery(() => ({
  load: request(devicesApi, "GET"),
  staleAfter: 0,
}));

export const reloadDevices = reload(devicesQuery());

/** For the screen that waits for a phone. Keeps `devicesQuery()` up to date, which has the list. */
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

/** Where phones find this Clanki. */
export const phoneAccessQuery = defineQuery(() => ({
  load: request(phoneAddressApi, "GET"),
}));

// The rest is only for the desktop app. The server refuses it to others.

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

/** A link that lets a phone in. */
export const createPairingLink = request(pairingLinksApi, "POST");

/** Also arrives when the page that sent it is gone. */
export const deletePairingLink = (id: string) =>
  request(pairingLinkApi, "DELETE", { params: { id }, keepalive: true });
