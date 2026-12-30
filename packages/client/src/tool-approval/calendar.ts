import type {
  AddEventPlan,
  ChangeEventPlan,
  DeleteEventPlan,
  EventWhen,
} from "@clanki/contracts/integrations/icloud-events";

import type { ApprovalBlock, ApprovalChange, ApprovalValue } from "./types.ts";

// The texts are times on the clock already, so the time zone of this device must not count.
const DATE = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const DAY_MS = 24 * 60 * 60_000;

function writeDate(text: string, daysLater = 0): string {
  const time = Date.parse(text.slice(0, 10)) + daysLater * DAY_MS;
  return Number.isNaN(time) ? text : DATE.format(time).replace(",", "");
}

function describeWhen({ start, end, isWholeDays, timeZone }: EventWhen): string {
  if (isWholeDays) {
    const [first, last] = [writeDate(start), writeDate(end, -1)];
    return first === last ? `${first}, the whole day` : `${first} to ${last}, whole days`;
  }
  const [startTime, endTime] = [start.slice(11), end.slice(11)];
  const last = start.slice(0, 10) === end.slice(0, 10) ? endTime : `${writeDate(end)}, ${endTime}`;
  return `${writeDate(start)}, ${startTime} to ${last} (${timeZone})`;
}

type Details = {
  title?: string | null;
  when?: EventWhen;
  location?: string | null;
  notes?: string | null;
};

const describeText = (text: string | null) => [text ?? "empty"];

/** Empty fields only when they are part of a change. */
function listValues({ title, when, location }: Details, change?: ApprovalChange): ApprovalValue[] {
  const isShown = (text: string | null | undefined): text is string | null =>
    text !== undefined && (text !== null || change !== undefined);
  return [
    ...(isShown(title) ? [{ name: "Title", value: describeText(title), change }] : []),
    ...(when ? [{ name: "When", value: [describeWhen(when)], change }] : []),
    ...(isShown(location) ? [{ name: "Location", value: describeText(location), change }] : []),
  ];
}

const listNotes = (notes: string | null | undefined, change?: ApprovalChange): ApprovalBlock[] =>
  notes ? [{ type: "long", title: "Notes", text: notes, isCode: false, change }] : [];

const listCalendar = (calendar: string): ApprovalValue => ({
  name: "Calendar",
  value: describeText(calendar),
});

const quoteTitle = (title: string | null) =>
  title === null ? "event without a title" : `“${title}”`;

export function describeNewEvent({ calendar, notes, ...plan }: AddEventPlan) {
  return {
    title: [`Add ${quoteTitle(plan.title)} to your calendar`],
    blocks: [
      {
        type: "values" as const,
        title: null,
        values: [listCalendar(calendar), ...listValues(plan)],
      },
      ...listNotes(notes),
    ],
    approveLabel: "Add",
  };
}

export function describeEventChange({ calendar, repeats, before, after }: ChangeEventPlan) {
  const old: Details = {
    ...(after.title !== undefined && { title: before.title }),
    ...(after.when && { when: before.when }),
    ...(after.location !== undefined && { location: before.location }),
  };
  return {
    title: [`Change ${quoteTitle(before.title)} in your calendar`],
    summary: ["Everything else stays the same."],
    blocks: [
      ...(repeats
        ? [
            {
              type: "warning" as const,
              text: ["This event repeats. All its times change, not only this one."],
            },
          ]
        : []),
      {
        type: "values" as const,
        title: null,
        values: [
          listCalendar(calendar),
          ...(after.when ? [] : listValues({ when: before.when })),
          ...listValues(old, "removed"),
          ...listValues(after, "added"),
        ],
      },
      ...(after.notes === undefined ? [] : listNotes(before.notes, "removed")),
      ...listNotes(after.notes, "added"),
    ],
    approveLabel: "Change",
  };
}

export function describeEventDeletion({ calendar, repeats, before }: DeleteEventPlan) {
  return {
    title: [`Delete ${quoteTitle(before.title)} from your calendar`],
    summary: ["This cannot be undone in Clanki."],
    blocks: [
      ...(repeats
        ? [
            {
              type: "warning" as const,
              text: ["This event repeats. All its times are deleted, not only this one."],
            },
          ]
        : []),
      {
        type: "values" as const,
        title: null,
        values: [listCalendar(calendar), ...listValues(before)],
      },
      ...listNotes(before.notes),
    ],
    approveLabel: "Delete",
  };
}
