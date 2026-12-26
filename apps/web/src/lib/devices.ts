import { queryOptions } from "@tanstack/react-query";

import { apiRequest } from "#/lib/api/client.ts";
import {
  deviceApi,
  devicesApi,
  pairingLinkApi,
  pairingLinksApi,
  phoneAddressApi,
} from "@clanki/contracts/api/endpoints";

export const devicesQueryOptions = queryOptions({
  queryKey: ["devices"],
  queryFn: () => apiRequest(devicesApi, "GET"),
  staleTime: 0,
});

export const phoneAccessQueryOptions = queryOptions({
  queryKey: ["phone-access"],
  queryFn: () => apiRequest(phoneAddressApi, "GET"),
});

export const removeDevice = (id: string) => apiRequest(deviceApi, "DELETE", { params: { id } });

export const savePhoneAddress = (address: string | null) =>
  apiRequest(phoneAddressApi, "PUT", { body: { address } });

export const createPairingLink = () => apiRequest(pairingLinksApi, "POST");

/** Also arrives when the page that sent it is gone. */
export const deletePairingLink = (id: string) =>
  apiRequest(pairingLinkApi, "DELETE", { params: { id }, keepalive: true });
