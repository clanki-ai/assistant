import type { makeFetchTransport } from "@sentry/react";

type MakeTransport = typeof makeFetchTransport;
type Envelope = Parameters<ReturnType<MakeTransport>["send"]>[0];

/** Sentry does not send it, and it refers back to itself. */
const INTERNAL_KEY = "sdkProcessingMetadata";
const QUERY_KEY = /^(?:query_string|(?:http|url)\.(?:query|fragment))$/;
const WORD = /[^\s"\\]+/g;
/** The code of a one-time link is longer. A colour, or the number of an issue, is not. */
const LONGEST_NAME = 8;

function cutAddress(word: string): string {
  const end = word.search(/[?#]/);
  const rest = word.slice(end + 1);
  const isAddress =
    end !== -1 &&
    rest !== "" &&
    (word.slice(0, end).includes("/") ||
      (word[end] === "?" && rest.includes("=")) ||
      rest.length > LONGEST_NAME);
  return isAddress ? word.slice(0, end) : word;
}

/** Sentry finds the source of a script also at such an address. */
const OWN_ORIGIN = "app://";

/**
 * Removes everything after the path from the addresses in what the browser is about to report. That
 * can be the token of a one-time link, or what the user searched for. The browser puts it in every
 * address that it remembers: of the page, its history, requests and how long they took.
 * Also removes where the owner runs Clanki. That is private, and Sentry drops what comes from localhost.
 *
 * @internal Exported for its tests.
 */
export function cleanAddresses<T>(report: T, origin: string): T {
  if (typeof report === "object" && report !== null) {
    for (const [key, value] of Object.entries(report)) {
      if (QUERY_KEY.test(key)) {
        Reflect.deleteProperty(report, key);
      } else if (typeof value === "string") {
        Reflect.set(report, key, value.replaceAll(WORD, cutAddress).replaceAll(origin, OWN_ORIGIN));
      } else if (key !== INTERNAL_KEY) {
        cleanAddresses(value, origin);
      }
    }
  }
  return report;
}

function clean([header, items]: Envelope, origin: string) {
  cleanAddresses(header, origin);
  for (const item of items) {
    cleanAddresses(item[1], origin);
  }
}

/** `origin` is the one of the page. */
export function withCleanAddresses(makeTransport: MakeTransport, origin: string): MakeTransport {
  return (options) => {
    const transport = makeTransport(options);
    return {
      ...transport,
      send: (envelope) => {
        clean(envelope, origin);
        return transport.send(envelope);
      },
    };
  };
}
