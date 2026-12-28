import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { XMLParser } from "fast-xml-parser";

import { withDefault } from "@clanki/contracts/schema";

import {
  IcloudNotAccepted,
  IcloudNotReached,
  IcloudRefused,
  IcloudUnanswered,
  IcloudUnreachable,
} from "./errors.ts";

const SERVER = "https://caldav.icloud.com/";
const REQUEST_TIME = "60 seconds";
const LISTS = new Set(["response", "propstat", "comp"]);

export type IcloudLogin = { address: string; key: string };

export type Calendar = {
  url: string;
  name: string;
  /** Changes with anything in the calendar. */
  version: string | undefined;
};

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
  displayname: Schema.optionalKey(Schema.String),
  getctag: Schema.optionalKey(Schema.String),
  "calendar-data": Schema.optionalKey(Schema.String),
  /** Text when it is empty. */
  resourcetype: Schema.optionalKey(
    Schema.Union([Schema.String, Schema.Struct({ calendar: Schema.optionalKey(Schema.Unknown) })]),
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
const send = Effect.fnUntraced(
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

const request = Effect.fnUntraced(function* (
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

const NAMESPACES =
  'xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:S="http://calendarserver.org/ns/"';
const askFor = (props: string) => `<propfind ${NAMESPACES}><prop>${props}</prop></propfind>`;

const findLink = Effect.fnUntraced(function* (
  login: IcloudLogin,
  url: string,
  name: "current-user-principal" | "calendar-home-set",
  tag: string,
) {
  const [answer] = yield* request(login, { url, method: "PROPFIND", depth: 0, body: askFor(tag) });
  const found = answer?.props[name];
  return found ? new URL(found.href, url).href : yield* Effect.fail(new IcloudUnreachable());
});

export const listCalendars = Effect.fnUntraced(function* (login: IcloudLogin) {
  const principal = yield* findLink(
    login,
    SERVER,
    "current-user-principal",
    "<current-user-principal/>",
  );
  const home = yield* findLink(login, principal, "calendar-home-set", "<C:calendar-home-set/>");
  const answers = yield* request(login, {
    url: home,
    method: "PROPFIND",
    depth: 1,
    body: askFor("<displayname/><resourcetype/><S:getctag/><C:supported-calendar-component-set/>"),
  });
  return answers.flatMap(({ url, props }): Calendar[] => {
    const { resourcetype, displayname, getctag: version } = props;
    const isCalendar = typeof resourcetype === "object" && "calendar" in resourcetype;
    const kinds = props["supported-calendar-component-set"]?.comp;
    // Lists of reminders are calendars too.
    const hasEvents = !kinds || kinds.some((kind) => kind["@name"] === "VEVENT");
    return isCalendar && hasEvents ? [{ url, name: displayname ?? "Calendar", version }] : [];
  });
});

const toTimestamp = (date: Date) => date.toISOString().replaceAll(/[-:]|\.\d+/g, "");

export const downloadEvents = Effect.fnUntraced(function* (
  login: IcloudLogin,
  url: string,
  { from, to }: { from: Date; to: Date },
) {
  const answers = yield* request(login, {
    url,
    method: "REPORT",
    depth: 1,
    body: `<C:calendar-query ${NAMESPACES}><prop><C:calendar-data/></prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range start="${toTimestamp(from)}" end="${toTimestamp(to)}"/></C:comp-filter></C:comp-filter></C:filter></C:calendar-query>`,
  });
  return answers.flatMap(({ url: eventUrl, props }) => {
    const text = props["calendar-data"];
    return text === undefined ? [] : [{ url: eventUrl, text }];
  });
});

/** An event with all its times, or null when it is gone. */
export const downloadEvent = Effect.fnUntraced(
  function* (login: IcloudLogin, url: string) {
    const { status, text, version } = yield* send(login, url, { method: "GET" });
    if (status === 404 || status === 410) {
      return null;
    }
    if (status === 401) {
      return yield* Effect.fail(new IcloudRefused());
    }
    return status === 200 && version !== null
      ? { text, version }
      : yield* Effect.fail(new IcloudNotReached());
  },
  Effect.catchTag("IcloudUnreachable", () => Effect.fail(new IcloudNotReached())),
);

/** False when the condition does not hold, and then nothing changed. */
const write = Effect.fnUntraced(
  function* (
    login: IcloudLogin,
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string },
  ) {
    const { status } = yield* send(login, url, init);
    if (status >= 200 && status < 300) {
      return true;
    }
    if (status === 412) {
      return false;
    }
    if (status === 401) {
      return yield* Effect.fail(new IcloudRefused());
    }
    // With 429 it asks to come back later.
    return yield* Effect.fail(
      status >= 500 || status === 429 ? new IcloudUnanswered() : new IcloudNotAccepted(),
    );
  },
  Effect.catchTag("IcloudUnreachable", () => Effect.fail(new IcloudUnanswered())),
);

const CALENDAR = { "content-type": "text/calendar; charset=utf-8" };

export const uploadNewEvent = (login: IcloudLogin, url: string, body: string) =>
  write(login, url, { method: "PUT", headers: { ...CALENDAR, "if-none-match": "*" }, body });

export const uploadEvent = (login: IcloudLogin, url: string, version: string, body: string) =>
  write(login, url, { method: "PUT", headers: { ...CALENDAR, "if-match": version }, body });

export const removeEvent = (login: IcloudLogin, url: string, version: string) =>
  write(login, url, { method: "DELETE", headers: { "if-match": version } });
