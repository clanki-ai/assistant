import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { entitiesApi, linksApi, rowsApi } from "@clanki/contracts/api/endpoints";
import { isDay } from "@clanki/contracts/dates";
import { toReadableName } from "@clanki/contracts/names";
import {
  type ColumnRecord,
  type ColumnShape,
  type ColumnType,
  type linkRecordSchema,
  rowRecordSchema,
  type RowValues,
} from "@clanki/contracts/ontology/types";

import { defineQuery, preload, reload } from "../cache.ts";
import { getSpace, Platform } from "../platform.ts";
import { request } from "../request.ts";
import { loadNewest, loadOlder } from "./pages.ts";

export const entitiesQuery = defineQuery(() => ({
  load: request(entitiesApi, "GET"),
  saved: { name: "entities", schema: entitiesApi.endpoints.GET.data },
}));

const reloadEntities = reload(entitiesQuery());

/** The entity can be newer than the list. */
export const preloadEntity = Effect.fnUntraced(function* (name: string) {
  const entities = yield* preload(entitiesQuery());
  if (!entities.some((entity) => entity.name === name)) {
    yield* reloadEntities;
  }
});

/** The server does not tell a guest which columns link to another table. */
const loadLinks = Effect.gen(function* () {
  const { connection } = yield* Platform;
  return getSpace(yield* connection) === null ? yield* request(linksApi, "GET") : [];
});

export const linksQuery = defineQuery(() => ({
  load: loadLinks,
  saved: { name: "links", schema: linksApi.endpoints.GET.data },
}));

export const reloadTables = Effect.all([reloadEntities, reload(linksQuery())], {
  concurrency: "unbounded",
});

type Row = typeof rowRecordSchema.Type;

export const rowsQuery = defineQuery((entity: string) => ({
  load: request(rowsApi, "GET", {
    params: { entity },
    query: { order: "desc", limit: "100" },
  }),
}));

const rowListSchema = Schema.Struct({
  rows: Schema.Array(rowRecordSchema),
  hasMore: Schema.Boolean,
});

/** Only some columns, because a row can hold a mail. */
type RowListName = { entity: string; columns: string };

const rowPage =
  ({ entity, columns }: RowListName) =>
  (page: { limit: string; beforeId: string | undefined }) =>
    request(rowsApi, "GET", { params: { entity }, query: { columns, order: "desc", ...page } });

export const rowListQuery = defineQuery((entity: string, columns: string) => ({
  load: (current: typeof rowListSchema.Type | undefined) =>
    loadNewest(rowPage({ entity, columns }), current),
  saved: { name: "row-list", schema: rowListSchema },
}));

export const loadOlderRows = (name: RowListName) =>
  loadOlder(rowListQuery(name.entity, name.columns), rowPage(name));

export const reloadRowList = ({ entity, columns }: RowListName) =>
  Effect.all([reloadTables, reload(rowListQuery(entity, columns))], { concurrency: "unbounded" });

export const rowQuery = defineQuery((entity: string, rowId: string) => ({
  // The server refuses to look for anything but a number.
  load: /^\d+$/.test(rowId)
    ? request(rowsApi, "GET", { params: { entity }, query: { id: rowId } }).pipe(
        Effect.map((rows) => rows.at(0) ?? null),
      )
    : Effect.succeed(null),
  saved: { name: "row", schema: Schema.NullOr(rowRecordSchema) },
}));

export const reloadRow = ({ entity, rowId }: { entity: string; rowId: string }) =>
  Effect.all([reloadTables, reload(rowQuery(entity, rowId))], {
    concurrency: "unbounded",
  });

export const isLongColumn = (name: string) => name === "body_text" || name === "body_html";

export const findTitleColumn = (columns: readonly ColumnShape[]) =>
  columns.find(({ name, type }) => type === "text" && !isLongColumn(name))?.name;

export type ShownColumn = ColumnRecord & {
  label: string;
  /** The table that the column links to. */
  target: string | null;
};

/** All but the ID, which means nothing to users. */
export const getShownColumns = (
  entity: { name: string; columns: readonly ColumnRecord[] },
  links: ReadonlyArray<typeof linkRecordSchema.Type>,
): ShownColumn[] =>
  entity.columns
    .filter(({ name }) => name !== "id")
    .map((column) => {
      const link = links.find(
        ({ source, columnName }) => source === entity.name && columnName === column.name,
      );
      return {
        ...column,
        label: toReadableName(link?.linkName ?? column.name),
        target: link?.target ?? null,
      };
    });

const TYPE_LABELS: Record<ColumnType, string> = {
  text: "Text",
  integer: "Whole number",
  real: "Number",
  boolean: "Yes or no",
  date: "Date",
  datetime: "Date and time",
};

export const describeColumnType = ({ type, target }: Pick<ShownColumn, "type" | "target">) =>
  target === null ? TYPE_LABELS[type] : `Link to ${toReadableName(target)}`;

/** For the names of the rows that another table links to. The newest 1000 are enough for a list. */
export const rowTitlesQuery = defineQuery((entity: string, column: string) => ({
  load: request(rowsApi, "GET", {
    params: { entity },
    query: { columns: `id,${column}`, order: "desc", limit: "1000" },
  }).pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, getRowTitle(row, column)])))),
}));

/** Before a page shows them. Without them it shows numbers, so a failure stops nothing. */
export const preloadRowNames = Effect.fnUntraced(function* (names: readonly string[]) {
  const entities = yield* preload(entitiesQuery());
  yield* Effect.forEach(
    entities.filter(({ name }) => names.includes(name)),
    ({ name, columns }) => {
      const column = findTitleColumn(columns);
      return column === undefined
        ? Effect.void
        : preload(rowTitlesQuery(name, column)).pipe(
            Effect.catchTag(["Unreachable", "Refused"], () => Effect.void),
          );
    },
    { concurrency: "unbounded", discard: true },
  );
});

/** Also loads the links. */
export const preloadLinkedNames = Effect.fnUntraced(function* (entity: string) {
  const links = yield* preload(linksQuery());
  yield* preloadRowNames(
    links.filter(({ source }) => source === entity).map(({ target }) => target),
  );
});

/** The columns that `amountsQuery` loads. */
export const listAmounts = (columns: readonly ColumnShape[]) =>
  columns
    .filter(({ type }) => type === "real")
    .map(({ name }) => name)
    .join(",");

/** The rows that the table shows, to give an amount on its own page as many decimals as there. */
export const amountsQuery = defineQuery((entity: string, columns: string) => ({
  load: request(rowsApi, "GET", {
    params: { entity },
    query: { columns: `id,${columns}`, order: "desc", limit: "100" },
  }),
}));

/** Without them an amount has its own decimals, so a failure stops nothing. */
export const preloadAmounts = Effect.fnUntraced(function* (name: string) {
  const entities = yield* preload(entitiesQuery());
  const amounts = listAmounts(entities.find((entity) => entity.name === name)?.columns ?? []);
  if (amounts !== "") {
    yield* preload(amountsQuery(name, amounts)).pipe(
      Effect.catchTag(["Unreachable", "Refused"], () => Effect.void),
    );
  }
});

/** So that amounts of money line up. Null when that would round a value. */
export function countDecimals(
  rows: ReadonlyArray<Partial<RowValues>>,
  { name, type }: Pick<ShownColumn, "name" | "type">,
): number | null {
  if (type !== "real" || name.endsWith("_at")) {
    return null;
  }
  const numbers = rows.map((row) => row[name]).filter((value) => typeof value === "number");
  const decimals = numbers.map((value) => String(value).split(".")[1]?.length ?? 0);
  return numbers.every((value) => /^-?\d+(\.\d{1,2})?$/.test(String(value)))
    ? Math.max(0, ...decimals)
    : null;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const timeFormats = new Map<string | undefined, Intl.DateTimeFormat>();

/** Keeps the format of each time zone, because making one is slow and a table shows many times. */
function formatTime(time: number, timeZone: string | undefined): string {
  const format =
    timeFormats.get(timeZone) ??
    new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone });
  timeFormats.set(timeZone, format);
  return format.format(time);
}

/**
 * A table of the user can have times as numbers, from before there was a type for them. A smaller
 * number would be from before 1974, and a larger one is no date.
 */
const isTime = (name: string, value: number) =>
  name.endsWith("_at") && value > 1e11 && value <= 8.64e15;

export function formatValue(
  // A row loaded before a column was added does not have it.
  row: Partial<RowValues>,
  { name, type, target }: Pick<ShownColumn, "name" | "type" | "target">,
  /** Of the user. Undefined for that of this device, while it is not known. */
  timeZone: string | undefined,
): string {
  const value = row[name];
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  if (target !== null) {
    return `${toReadableName(target)} #${value}`;
  }
  if (type === "boolean") {
    // The server gives 1 or 0.
    return value === 0 ? "No" : "Yes";
  }
  if (typeof value === "number" && (type === "datetime" || isTime(name, value))) {
    return formatTime(value, timeZone);
  }
  const text = String(value);
  return isDay(text) ? dayFormat.format(new Date(text)) : text;
}

export function getRowTitle(row: Row, column: string | undefined): string {
  const title = column === undefined ? "" : String(row[column] ?? "").trim();
  return title === "" ? `#${row.id}` : title;
}

/** For the top of its page, where a number alone would not say what it is. */
export function getPageTitle(entity: { name: string; columns: readonly ColumnRecord[] }, row: Row) {
  const title = getRowTitle(row, findTitleColumn(entity.columns));
  return title === `#${row.id}` ? `${toReadableName(entity.name)} ${title}` : title;
}
