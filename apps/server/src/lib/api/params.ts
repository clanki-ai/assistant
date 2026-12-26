import * as Effect from "effect/Effect";

import { InvalidRequest } from "./response.ts";

export function requirePositiveIntParam(raw: string, label: string) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0
    ? Effect.succeed(id)
    : Effect.fail(new InvalidRequest(`Invalid ${label}`));
}
