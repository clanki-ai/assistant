import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

import { SCRIPT_NONCE_HEADER } from "#/lib/script-policy.ts";

export const getScriptNonce = createIsomorphicFn()
  .server(() => getRequestHeader(SCRIPT_NONCE_HEADER))
  .client(() => undefined);
