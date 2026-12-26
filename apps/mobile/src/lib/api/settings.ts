import { apiRequest } from "#/lib/api/client.ts";
import type { Session } from "#/lib/session.ts";
import { aiProvidersApi, deviceApi, devicesApi, modelsApi } from "@clanki/contracts/api/endpoints";

/** The server asks the programs of the AI providers, which can be slow to start. */
const PROVIDER_TIMEOUT_MS = 60_000;

export const loadProviders = (session: Session) =>
  apiRequest({ ...session, timeoutMs: PROVIDER_TIMEOUT_MS }, aiProvidersApi, "GET");

export const chooseProvider = (session: Session, provider: string) =>
  apiRequest(session, aiProvidersApi, "PATCH", { body: { provider } });

export const loadModels = (session: Session, provider: string) =>
  apiRequest({ ...session, timeoutMs: PROVIDER_TIMEOUT_MS }, modelsApi, "GET", {
    params: { provider },
  });

export const chooseModel = (
  session: Session,
  provider: string,
  purpose: "chat" | "automation",
  model: string,
) => apiRequest(session, modelsApi, "PATCH", { params: { provider }, body: { purpose, model } });

/** Everything that has access. */
export const loadDevices = (session: Session) => apiRequest(session, devicesApi, "GET");

export const removeDevice = (session: Session, id: string) =>
  apiRequest(session, deviceApi, "DELETE", { params: { id } });
