import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { XMLParser } from "fast-xml-parser";

import { withDefault } from "@clanki/contracts/schema";

import { IcloudRefused, IcloudUnreachable } from "./errors.ts";

const REQUEST_TIME = "60 seconds";
const LISTS = new Set(["response", "propstat", "comp"]);

export type IcloudLogin = { address: string; key: string };

const parser = new XMLParser({
  removeNSPrefix: true,
  // Apple writes `xmlns` on every element, which would turn its text into an object.
  ignoreAttributes: (name) => name !== "name",
  attributeNamePrefix: "@",
  parseTagValue: false,
  // Also reads characters that are written as a number, such as `&#13;`.
  // oxlint-disable-next-line typescript/no-deprecated -- its successor needs a decoder of our own
  htmlEntities: true,
  isArray: (name) => LISTS.has(name),
});

const link = Schema.Struct({ href: Schema.String });
const propsSchema = Schema.Struct({
  "current-user-principal": Schema.optionalKey(link),
  "calendar-home-set": Schema.optionalKey(link),
  "addressbook-home-set": Schema.optionalKey(link),
  displayname: Schema.optionalKey(Schema.String),
  getetag: Schema.optionalKey(Schema.String),
  getctag: Schema.optionalKey(Schema.String),
  "calendar-data": Schema.optionalKey(Schema.String),
  "address-data": Schema.optionalKey(Schema.String),
  /** Text when it is empty. */
  resourcetype: Schema.optionalKey(
    Schema.Union([
      Schema.String,
      Schema.Struct({
        calendar: Schema.optionalKey(Schema.Unknown),
        addressbook: Schema.optionalKey(Schema.Unknown),
      }),
    ]),
  ),
  "supported-calendar-component-set": Schema.optionalKey(
    Schema.Struct({ comp: Schema.Array(Schema.Struct({ "@name": Schema.String })) }),
  ),
});
type Props = typeof propsSchema.Type;

const readProps = Schema.decodeUnknownSync(propsSchema);

const readAnswer = Schema.decodeUnknownSync(
  Schema.Struct({
    multistatus: Schema.Union([
      // Without any response.
      Schema.String,
      Schema.Struct({
        response: withDefault(
          Schema.Array(
            Schema.Struct({
              href: Schema.String,
              propstat: withDefault(
                Schema.Array(Schema.Struct({ status: Schema.String, prop: Schema.Unknown })),
                [],
              ),
            }),
          ),
          [],
        ),
      }),
    ]),
  }),
);

/** Only the properties that were found. Servers list the others too, empty and with another status. */
function readResponses(text: string, url: string): Array<{ url: string; props: Props }> {
  const { multistatus } = readAnswer(parser.parse(text));
  if (typeof multistatus === "string") {
    return [];
  }
  return multistatus.response.map(({ href, propstat }) => {
    const found = propstat.find(({ status }) => status.includes(" 200"));
    return { url: new URL(href, url).href, props: found ? readProps(found.prop) : {} };
  });
}

/** The answer, whatever its status is. */
export const send = Effect.fnUntraced(
  function* (
    { address, key }: IcloudLogin,
    url: string,
    { headers, ...init }: { method: string; headers?: Record<string, string>; body?: string },
  ) {
    const authorization = `Basic ${Buffer.from(`${address}:${key}`).toString("base64")}`;
    return yield* Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch(url, {
          ...init,
          headers: { authorization, ...headers },
          signal,
        });
        const version = response.headers.get("etag");
        return { status: response.status, text: await response.text(), version };
      },
      catch: () => new IcloudUnreachable(),
    });
  },
  Effect.timeoutOrElse({
    duration: REQUEST_TIME,
    orElse: () => Effect.fail(new IcloudUnreachable()),
  }),
  // The gate for the tools of the AI cannot be interrupted, and then the limit would not work.
  Effect.interruptible,
);

export const request = Effect.fnUntraced(function* (
  login: IcloudLogin,
  { url, method, depth, body }: { url: string; method: string; depth: 0 | 1; body: string },
) {
  const { status, text } = yield* send(login, url, {
    method,
    headers: { depth: String(depth), "content-type": "application/xml; charset=utf-8" },
    body: `<?xml version="1.0" encoding="utf-8"?>${body}`,
  });
  if (status !== 207) {
    return yield* Effect.fail(status === 401 ? new IcloudRefused() : new IcloudUnreachable());
  }
  return yield* Effect.try({
    try: () => readResponses(text, url),
    catch: () => new IcloudUnreachable(),
  });
});

export const NAMESPACES =
  'xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="urn:ietf:params:xml:ns:carddav" xmlns:S="http://calendarserver.org/ns/"';
export const askFor = (props: string) => `<propfind ${NAMESPACES}><prop>${props}</prop></propfind>`;

const findLink = Effect.fnUntraced(function* (
  login: IcloudLogin,
  url: string,
  name: "current-user-principal" | "calendar-home-set" | "addressbook-home-set",
  tag: string,
) {
  const [answer] = yield* request(login, { url, method: "PROPFIND", depth: 0, body: askFor(tag) });
  const found = answer?.props[name];
  return found ? new URL(found.href, url).href : yield* Effect.fail(new IcloudUnreachable());
});

/** The address of the folder with all calendars or address books of the user. */
export const findHome = Effect.fnUntraced(function* (
  login: IcloudLogin,
  server: string,
  name: "calendar-home-set" | "addressbook-home-set",
  tag: string,
) {
  const principal = yield* findLink(
    login,
    server,
    "current-user-principal",
    "<current-user-principal/>",
  );
  return yield* findLink(login, principal, name, tag);
});
