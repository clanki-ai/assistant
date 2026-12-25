import { apiRequest } from "#/lib/api/client.ts";
import { aiProviderInfoSchema } from "#/lib/api/schemas.ts";

export const aiProviderQueryOptions = {
  queryKey: ["ai-provider"],
  queryFn: () => apiRequest("/api/ai-provider", aiProviderInfoSchema),
};
