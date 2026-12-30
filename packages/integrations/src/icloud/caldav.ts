import * as Effect from "effect/Effect";

import { askFor, findHome, type IcloudLogin, NAMESPACES, request, send } from "./dav.ts";
import { IcloudNotAccepted, IcloudNotReached, IcloudRefused, IcloudUnanswered } from "./errors.ts";

const SERVER = "https://caldav.icloud.com/";

export type Calendar = {
  url: string;
  name: string;
  /** Changes with anything in the calendar. */
  version: string | undefined;
};

export const listCalendars = Effect.fnUntraced(function* (login: IcloudLogin) {
  const home = yield* findHome(login, SERVER, "calendar-home-set", "<C:calendar-home-set/>");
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
