import { createContext } from "react";

export type ShownApp = {
  /** Of the `PortalHost` that the web view moves to. */
  readonly place: string;
  readonly source: string;
  /** Begins each message from and to its page. No other page can know it. */
  readonly key: string;
  readonly onMessage: (message: string) => void;
  /** Once the owner can see the page. */
  readonly onPainted: () => void;
  /** iOS ended the page, which can happen when it needs memory. */
  readonly onStop: () => void;
};

export type AppWebView = {
  /** Until the function that it gives is called. Of several, the last one that began is shown. */
  readonly show: (app: ShownApp) => () => void;
  readonly send: (message: string) => void;
};

export const AppWebViewContext = createContext<AppWebView>({
  show: () => () => undefined,
  send: () => undefined,
});
