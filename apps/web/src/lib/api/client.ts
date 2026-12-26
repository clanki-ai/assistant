import { Refused } from "@clanki/client/errors";
import { request } from "@clanki/client/request";
import type {
  ApiContract,
  EndpointTypes,
  InputArgument,
  Method,
} from "@clanki/contracts/api/contract";
import { client } from "#/lib/client.ts";

/** For `catch`, where the page itself shows that something does not exist. */
export function ignoreApiError(code: string) {
  return (error: unknown) => {
    if (!(error instanceof Refused && error.code === code)) {
      throw error;
    }
  };
}

/** For pages that still use React Query. Goes away with the last of them: see `client.md`. */
export async function apiRequest<
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  M extends keyof Types & Method,
>(
  contract: ApiContract<Path, Types>,
  method: M,
  ...input: InputArgument<Path, Types[M]>
): Promise<Types[M]["data"]> {
  return client.run(request(contract, method, ...input));
}
