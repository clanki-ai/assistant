import * as Effect from "effect/Effect";

import {
  integrationApi,
  integrationCalendarsApi,
  integrationsApi,
  integrationSyncApi,
} from "@clanki/contracts/api/endpoints";
import type { ChooseCalendarInput } from "@clanki/contracts/integrations/icloud";
import type { IntegrationRecord, IntegrationType } from "@clanki/contracts/integrations/types";

import { defineQuery, invalidate, update } from "../cache.ts";
import { request } from "../request.ts";

export const integrationsQuery = defineQuery(() => ({ load: request(integrationsApi, "GET") }));

export const refreshIntegrations = invalidate(integrationsQuery());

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
      Effect.tap(showIntegration),
      Effect.ensuring(refreshIntegrations),
    );

export const connectGmail = connectWith("gmail");
export const connectIcloud = connectWith("icloud");

export const icloudCalendarsQuery = defineQuery((id: number) => ({
  load: request(integrationCalendarsApi, "GET", { params: { id: String(id) } }),
}));

export const chooseIcloudCalendar = ({ id, ...body }: { id: number } & ChooseCalendarInput) =>
  request(integrationCalendarsApi, "PATCH", { params: { id: String(id) }, body }).pipe(
    Effect.tap((calendars) => update(icloudCalendarsQuery(id), () => calendars)),
  );

export const syncIntegration = (id: number) =>
  request(integrationSyncApi, "POST", { params: { id: String(id) } }).pipe(
    Effect.ensuring(refreshIntegrations),
  );

export const disconnectIntegration = (id: number) =>
  request(integrationApi, "DELETE", { params: { id: String(id) } }).pipe(
    Effect.tap(showIntegration),
  );
