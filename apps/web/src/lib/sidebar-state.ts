import { createIsomorphicFn } from "@tanstack/react-start";

import { readServerSidebarOpen } from "#/lib/hint-cookies.server.ts";

/** Whether the sidebar was left open, from the cookie that `SidebarProvider` writes. */
export const isSidebarOpen = createIsomorphicFn()
  .server(() => readServerSidebarOpen())
  .client(() => !/(?:^|; )sidebar_state=false/.test(document.cookie));
