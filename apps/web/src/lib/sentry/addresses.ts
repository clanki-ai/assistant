import type { makeFetchTransport } from "@sentry/react";

type MakeTransport = typeof makeFetchTransport;
type Envelope = Parameters<ReturnType<MakeTransport>["send"]>[0];

/** Sentry's own, which it does not send. It refers back to itself. */
const INTERNAL_KEY = "sdkProcessingMetadata";
/** Hold only the query or the fragment of an address. */
const QUERY_KEY = /^(?:query_string|(?:http|url)\.(?:query|fragment))$/;
/** The styles of a page, where `#` starts a colour. They come from the app. */
const STYLE_KEY = "_cssText";
const WORD = /[^\s"\\]+/g;
/** The code of a one-time link is longer. A colour, or the number of an issue, is not. */
const LONGEST_NAME = 8;

/** Cuts a word off after the path when it is an address, in whatever form. */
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

/**
 * Removes everything after the path from the addresses in what the browser is about to report. That
 * can be the token of a one-time link, or what the user searched for. The browser puts it in every
 * address that it remembers: of the page, its history, requests and how long they took.
 *
 * @internal Exported for its tests.
 */
export function removeQueries<T>(report: T): T {
  if (typeof report === "object" && report !== null) {
    for (const [key, value] of Object.entries(report)) {
      if (QUERY_KEY.test(key)) {
        Reflect.deleteProperty(report, key);
      } else if (typeof value === "string" && key !== STYLE_KEY) {
        Reflect.set(report, key, value.replaceAll(WORD, cutAddress));
      } else if (key !== INTERNAL_KEY) {
        removeQueries(value);
      }
    }
  }
  return report;
}

/** A recording is a line about it, and a line with all that was recorded. */
const cleanRecording = (recording: string): string =>
  recording
    .split("\n")
    .map((line) => (line === "" ? line : JSON.stringify(removeQueries<unknown>(JSON.parse(line)))))
    .join("\n");

/** Changes the report itself. Throws for one that cannot be cleaned, such as a compressed recording. */
function clean([header, items]: Envelope) {
  removeQueries(header);
  for (const item of items) {
    const [{ type }, payload] = item;
    if (type === "replay_recording") {
      if (typeof payload !== "string") {
        throw new TypeError("The recording is compressed");
      }
      Reflect.set(item, 1, cleanRecording(payload));
    } else if (type !== "attachment") {
      removeQueries(payload);
    }
  }
}

/**
 * Cleans all that the browser sends to Sentry: errors, traces, logs, and the recording of the page,
 * for which Sentry has no other hook. A recording has the address of the page and of its links.
 */
export function withoutQueries(makeTransport: MakeTransport): MakeTransport {
  return (options) => {
    const transport = makeTransport(options);
    return {
      ...transport,
      send: (envelope) => {
        try {
          clean(envelope);
        } catch {
          // Better no report than one with a token.
          return Promise.resolve({});
        }
        return transport.send(envelope);
      },
    };
  };
}
