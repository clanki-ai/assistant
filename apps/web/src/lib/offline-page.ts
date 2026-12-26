import { log } from "@clanki/contracts/log";

/** Shows a page of our own when the computer that runs Clanki cannot be reached. */
export function registerOfflinePage(): void {
  if (import.meta.env.PROD && window.location.protocol === "https:") {
    navigator.serviceWorker
      .register("/service-worker.js")
      .catch((error: unknown) => log.warn(error));
  }
}
