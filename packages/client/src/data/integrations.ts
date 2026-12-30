import * as Effect from "effect/Effect";

import {
  integrationApi,
  integrationCalendarsApi,
  integrationIcloudApi,
  integrationsApi,
  integrationSyncApi,
} from "@clanki/contracts/api/endpoints";
import type {
  ChooseCalendarInput,
  ChooseIcloudPartInput,
} from "@clanki/contracts/integrations/icloud";
import type { IntegrationRecord, IntegrationType } from "@clanki/contracts/integrations/types";

import { defineQuery, invalidate, update } from "../cache.ts";
import { allowTime, request } from "../request.ts";

/** Google and Apple answer first, and either can be slow. */
const VENDOR_TIME = "2 minutes";

export const integrationsQuery = defineQuery(() => ({ load: request(integrationsApi, "GET") }));

const refreshIntegrations = invalidate(integrationsQuery());

const showIntegration = (integration: IntegrationRecord) =>
  update(integrationsQuery(), (all) => [
    ...all.filter(({ id }) => id !== integration.id),
    integration,
  ]);

/** The server goes on when this is interrupted, and can still connect. */
const connectWith =
  (type: IntegrationType) =>
  ({ address, key }: { address: string; key: string }) =>
    request(integrationsApi, "POST", { body: { type, address, key } }).pipe(
      allowTime(VENDOR_TIME),
      Effect.tap(showIntegration),
      Effect.ensuring(refreshIntegrations),
    );

export const connectGmail = connectWith("gmail");
export const connectIcloud = connectWith("icloud");

export const icloudPartsQuery = defineQuery((id: number) => ({
  load: request(integrationIcloudApi, "GET", { params: { id: String(id) } }),
}));

export const chooseIcloudPart = ({ id, ...body }: { id: number } & ChooseIcloudPartInput) =>
  request(integrationIcloudApi, "PATCH", { params: { id: String(id) }, body }).pipe(
    allowTime(VENDOR_TIME),
    Effect.tap((parts) => update(icloudPartsQuery(id), () => parts)),
  );

export const icloudCalendarsQuery = defineQuery((id: number) => ({
  load: request(integrationCalendarsApi, "GET", { params: { id: String(id) } }).pipe(
    allowTime(VENDOR_TIME),
  ),
}));

export const chooseIcloudCalendar = ({ id, ...body }: { id: number } & ChooseCalendarInput) =>
  request(integrationCalendarsApi, "PATCH", { params: { id: String(id) }, body }).pipe(
    allowTime(VENDOR_TIME),
    Effect.tap((calendars) => update(icloudCalendarsQuery(id), () => calendars)),
  );

export const syncIntegration = (id: number) =>
  request(integrationSyncApi, "POST", { params: { id: String(id) } }).pipe(
    allowTime(VENDOR_TIME),
    Effect.ensuring(refreshIntegrations),
  );

export const disconnectIntegration = (id: number) =>
  request(integrationApi, "DELETE", { params: { id: String(id) } }).pipe(
    Effect.tap(showIntegration),
  );
