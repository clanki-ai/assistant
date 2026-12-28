import { createContext } from "react";

/** Opens the sidebar, which `SidebarLayout` provides. */
export const OpenSidebarContext = createContext<() => void>(() => undefined);
