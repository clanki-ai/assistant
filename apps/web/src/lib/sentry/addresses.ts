import type { makeFetchTransport } from "@sentry/react";

type MakeTransport = typeof makeFetchTransport;
type Envelope = Parameters<ReturnType<MakeTransport>["send"]>[0];

/** Sentry does not send it, and it refers back to itself. */
const INTERNAL_KEY = "sdkProcessingMetadata";
const QUERY_KEY = /^(?:query_string|(?:http|url)\.(?:query|fragment))$/;
/** Styles, where `#` starts a colour. */
const STYLE_KEY = "_cssText";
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

const cleanRecording = (recording: string): string =>
  recording
    .split("\n")
    .map((line) => (line === "" ? line : JSON.stringify(removeQueries<unknown>(JSON.parse(line)))))
    .join("\n");

/** Throws for what it cannot clean, such as a compressed recording. */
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

/** Addresses can hold one-time links. Sentry has no other hook for the recording. */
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
