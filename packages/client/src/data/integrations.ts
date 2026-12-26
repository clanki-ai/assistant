import * as Effect from "effect/Effect";

import {
  integrationApi,
  integrationsApi,
  integrationSyncApi,
} from "@clanki/contracts/api/endpoints";
import type { IntegrationRecord } from "@clanki/contracts/integrations/types";

import { defineQuery, invalidate, update } from "../cache.ts";
import { request } from "../request.ts";

export const integrationsQuery = defineQuery(() => ({
  load: request(integrationsApi, "GET"),
  // The server syncs by itself, and has no events that tell how it goes.
  refreshEvery: () => "3 seconds",
}));

export const refreshIntegrations = invalidate(integrationsQuery());

const showIntegration = (integration: IntegrationRecord) =>
  update(integrationsQuery(), (all) => [
    ...all.filter(({ id }) => id !== integration.id),
    integration,
  ]);

/**
 * Tests the key first, and fails with an explanation for the user when Google refuses it. The server
 * goes on when this is interrupted, and can still connect.
 */
export const connectGmail = ({ address, key }: { address: string; key: string }) =>
  request(integrationsApi, "POST", { body: { type: "gmail", address, key } }).pipe(
    Effect.tap(showIntegration),
    Effect.ensuring(refreshIntegrations),
  );

/** Also when it fails, the integration tells why. */
export const syncIntegration = (id: number) =>
  request(integrationSyncApi, "POST", { params: { id: String(id) } }).pipe(
    Effect.ensuring(refreshIntegrations),
  );

export const disconnectIntegration = (id: number) =>
  request(integrationApi, "DELETE", { params: { id: String(id) } }).pipe(
    Effect.tap(showIntegration),
  );
