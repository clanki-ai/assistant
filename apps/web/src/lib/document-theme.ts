import { createIsomorphicFn } from "@tanstack/react-start";

import { readServerThemeClass } from "#/lib/hint-cookies.server.ts";

export const getDocumentThemeClass = createIsomorphicFn()
  .server(() => readServerThemeClass())
  .client(() => undefined);
