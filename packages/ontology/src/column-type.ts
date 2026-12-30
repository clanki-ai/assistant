import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import type {
  ChangeColumnTypeInput,
  ColumnShape,
  ColumnType,
  RowValues,
} from "@clanki/contracts/ontology/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { quoteIdentifier, trustRows } from "@clanki/db/raw-sql";
import { query } from "@clanki/db/service";

import { buildChangeColumnTypeSql } from "./ddl.ts";
import { requireEntityByName } from "./entities.ts";
import { getEntityColumns } from "./introspect.ts";
import { listLinks } from "./links.ts";
import { requireColumn, validateRowValue } from "./row-validation.ts";
import { checkColumnsUnmanaged, oneAtATime, readStoredValue } from "./rows.ts";

class TypeNotChanged extends AppError {
  readonly _tag = "TypeNotChanged";

  constructor(message: string, code: string) {
    super(`Nothing changed. ${message}`, code, 409);
  }
}

const ACCEPTED: Record<ColumnType, string> = {
  text: "any value",
  integer: "a whole number such as 42, with nothing around it",
  real: "a number such as 12.5, with a point and nothing around it",
  boolean: "yes, no, true, false, 1 or 0",
  date: "a day such as 2026-12-30, without a time",
  datetime: "a day with a time such as 2026-12-30T14:05, or milliseconds since 1970",
};

const YES_OR_NO = new Map([
  ["yes", 1],
  ["true", 1],
  ["1", 1],
  ["no", 0],
  ["false", 0],
  ["0", 0],
]);

/**
 * Only text that the number gives back, apart from zeros at the end of its decimals. So 0612, which
 * can be a phone number, and more digits than a number can hold do not fit.
 */
function parseNumber(text: string): number | undefined {
  const number = Number(text);
  const plain = text.replace(/\.0+$|(\.\d*[1-9])0+$/, "$1");
  return Number.isFinite(number) && String(number) === plain ? number : undefined;
}

/** A datetime has milliseconds, so it would drop the rest. */
const isTooPrecise = (text: string) => /\.\d{3}\d*[1-9]/.test(text);

type Stored = string | number;

function toText(from: ColumnType, value: Stored): string | undefined {
  if (from === "boolean") {
    return value === 1 ? "yes" : value === 0 ? "no" : undefined;
  }
  return String(readStoredValue(from, value));
}

/** What to write into a column of the new type. Undefined when that would lose something. */
function convert(from: ColumnType, to: ColumnType, value: Stored): RowValues[string] | undefined {
  if (to === "text") {
    return toText(from, value);
  }
  if (value === "") {
    return null;
  }
  if (to === "boolean") {
    return YES_OR_NO.get(String(value).toLowerCase());
  }
  if (typeof value === "number") {
    // As a number it would be the first milliseconds of 1970.
    return from === "boolean" && to === "datetime" ? undefined : value;
  }
  if (to === "datetime") {
    return isTooPrecise(value) ? undefined : value;
  }
  return to === "date" ? value : parseNumber(value);
}

/** Few enough that reading them holds up nothing else. */
const PAGE = 1_000;
const MAX_EXAMPLES = 5;
const MAX_EXAMPLE_LENGTH = 100;

function describeExample(type: ColumnType, { id, value }: { id: number; value: Stored }) {
  const shown = readStoredValue(type, value);
  const text = typeof shown === "string" ? shown.slice(0, MAX_EXAMPLE_LENGTH) : shown;
  return `row ${id}: ${JSON.stringify(text)}`;
}

const readPage = (tableName: string, column: string, afterId: number) => {
  const name = sql.raw(quoteIdentifier(column));
  return Effect.map(
    query((db) =>
      db.all(
        sql`SELECT id, ${name} AS value FROM ${sql.identifier(tableName)} WHERE id > ${afterId} AND ${name} IS NOT NULL ORDER BY id LIMIT ${PAGE}`,
      ),
    ),
    (rows) => trustRows<{ id: number; value: Stored }>(rows),
  );
};

/** Gives the new values by the id of their row, in pages, or fails when some do not fit. */
const convertValues = Effect.fnUntraced(function* (
  tableName: string,
  { type: from, ...column }: ColumnShape,
  to: ColumnType,
) {
  const target = { ...column, type: to };
  const pages: Array<Record<string, Stored | null>> = [];
  const examples: string[] = [];
  let count = 0;
  let refused = 0;
  let lastId = 0;
  for (;;) {
    const rows = yield* readPage(tableName, column.name, lastId);
    const last = rows.at(-1);
    if (!last) {
      break;
    }
    lastId = last.id;
    count += rows.length;
    const changed: Record<string, Stored | null> = {};
    for (const row of rows) {
      const converted = convert(from, to, row.value);
      const accepted =
        converted === undefined
          ? undefined
          : yield* validateRowValue(target, converted).pipe(
              Effect.catchTag("InvalidRowInput", () => Effect.undefined),
            );
      if (accepted === undefined) {
        refused += 1;
        if (examples.length < MAX_EXAMPLES) {
          examples.push(describeExample(from, row));
        }
      } else if (accepted !== row.value || from === "real") {
        // A large whole number in a real column is not stored as an integer.
        changed[row.id] = accepted;
      }
    }
    pages.push(changed);
    yield* Effect.yieldNow;
  }
  if (refused > 0) {
    const accepts = `${ACCEPTED[to]}${column.required ? ", and not empty, because the column is required" : ""}`;
    return yield* Effect.fail(
      new TypeNotChanged(
        `${refused} of the ${count} values in column "${column.name}" cannot become ${to} without losing something. It takes ${accepts}. Such as ${examples.join(", ")}`,
        "values_do_not_fit",
      ),
    );
  }
  return pages.filter((page) => Object.keys(page).length > 0);
});

/**
 * Every value must fit the new type without losing anything. No row events: the rows mean the same as
 * before, so no automation may start.
 */
export const changeColumnType = Effect.fnUntraced(function* ({
  entity,
  column: columnName,
  from,
  to,
}: ChangeColumnTypeInput) {
  const { tableName } = yield* requireEntityByName(entity);
  const columns = yield* getEntityColumns(entity);
  const column = yield* requireColumn(
    new Map(columns.map((item) => [item.name, item])),
    columnName,
  );
  const links = yield* listLinks;
  if (
    columnName === "id" ||
    links.some((link) => link.source === entity && link.columnName === columnName)
  ) {
    return yield* Effect.fail(
      new TypeNotChanged(
        `Column "${columnName}" of "${entity}" says which row is meant, so it keeps its type`,
        "column_type_fixed",
      ),
    );
  }
  yield* checkColumnsUnmanaged(entity, [columnName]);
  if (column.type !== from || column.type === to) {
    return yield* Effect.fail(
      new TypeNotChanged(
        `Column "${columnName}" of "${entity}" has the type ${column.type}`,
        "column_type_differs",
      ),
    );
  }

  const pages = yield* convertValues(tableName, column, to);
  const table = sql.identifier(tableName);
  const name = sql.raw(quoteIdentifier(columnName));
  yield* query(async (db) => {
    await db.batch([
      // First, because a text column would store the new numbers as text again.
      db.run(sql.raw(buildChangeColumnTypeSql(tableName, { ...column, type: to }))),
      ...pages.map((page) =>
        db.run(
          sql`UPDATE ${table} SET ${name} = changed.value FROM json_each(${JSON.stringify(page)}) AS changed WHERE ${table}.id = CAST(changed.key AS INTEGER)`,
        ),
      ),
    ]);
    announce([topics.entities, topics.rows(entity)]);
  });
  return { ...column, type: to };
}, oneAtATime);
