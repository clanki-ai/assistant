import { createContext, type RefCallback } from "react";

/** Watches the card that stands out, for the notice that does so while the card is off the screen. */
export const WatchRequestContext = createContext<RefCallback<HTMLElement> | null>(null);
