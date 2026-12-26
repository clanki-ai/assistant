/** Sentry's own, which it does not send. It refers back to itself. */
const INTERNAL_KEY = "sdkProcessingMetadata";

/**
 * Removes the token of a one-time link from whatever the browser is about to report. The browser
 * puts it in every address that it remembers: of the page, its history and how long it took to load.
 */
export function removeLinkTokens<T>(report: T): T {
  if (typeof report === "object" && report !== null) {
    for (const [key, value] of Object.entries(report)) {
      if (typeof value === "string") {
        Reflect.set(report, key, value.replaceAll(/(\/connect\/?)#[^\s"\\]*/g, "$1"));
      } else if (key !== INTERNAL_KEY) {
        removeLinkTokens(value);
      }
    }
  }
  return report;
}
