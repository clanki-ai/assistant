import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";
import { deviceSchema, pairingLinkSchema, phoneAccessSchema } from "@clanki/contracts/api/devices";

const nothing = z.unknown();

export const devicesQueryOptions = queryOptions({
  queryKey: ["devices"],
  queryFn: () => apiRequest("/api/devices", z.array(deviceSchema)),
  staleTime: 0,
});

export const phoneAccessQueryOptions = queryOptions({
  queryKey: ["phone-access"],
  queryFn: () => apiRequest("/api/phone-address", phoneAccessSchema),
});

export const removeDevice = (id: string) =>
  apiRequest(`/api/devices/${encodeURIComponent(id)}`, nothing, { method: "DELETE" });

export const savePhoneAddress = (address: string | null) =>
  apiRequest("/api/phone-address", phoneAccessSchema, {
    method: "PUT",
    body: JSON.stringify({ address }),
  });

export const createPairingLink = () =>
  apiRequest("/api/pairing-links", pairingLinkSchema, { method: "POST" });

/** Also arrives when the page that sent it is gone. */
export const deletePairingLink = (id: string) =>
  apiRequest(`/api/pairing-links/${encodeURIComponent(id)}`, nothing, {
    method: "DELETE",
    keepalive: true,
  });
