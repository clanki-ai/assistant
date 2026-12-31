import { OPEN_PAGE_TOOL } from "@clanki/contracts/chats/browse";
import { READ_PAGE_TOOL } from "@clanki/contracts/chats/read-page";
import { entityNameInSql, quoteIdentifier } from "@clanki/db/raw-sql";
import { chatMessages, chats, chatToolCalls, ontologyEntities } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { runEntityQuery } from "@clanki/ontology/entity-query";
import { getEntityColumns } from "@clanki/ontology/introspect";
import { and, eq, inArray, or, type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import * as Effect from "effect/Effect";

const STOPS = [" ", "\n", "\r", "\t", "\u00A0", '"', "'", "<", "\\"];
/** What follows an address in a text. The backslash is for text that is stored as JSON. */
const ENDS = [
  ...STOPS,
  ">",
  ")",
  "]",
  "}",
  "|",
  "`",
  "*",
  // Only at the end of a sentence, because an address can hold these too.
  ...[".", ",", ";", ":", "!", "?"].flatMap((mark) => STOPS.map((stop) => mark + stop)),
];

type Spellings = {
  /** As it is, and as it is in HTML. Few texts have either, so that is a fast first check. */
  plain: string;
  escaped: string;
  /** With all that can follow them, as a JSON array. */
  all: string;
};

/**
 * All ways in which a text can hold the whole address. Only a part of a longer one does not count: with
 * enough of those to choose from, the choice itself could tell something.
 */
function listSpellings(address: string): Spellings {
  // People leave the scheme out.
  const bare = address.replace(/^https?:\/\//, "").replace(/^([^/?#]+)\/$/, "$1");
  const isWholeSite = !/[/?#]/.test(bare);
  const escaped = bare.replaceAll("&", "&amp;");
  const spellings = new Set([bare, escaped, ...(isWholeSite ? [`${bare}/`] : [])]);
  const all = [...spellings].flatMap((spelling) => ENDS.map((end) => spelling + end));
  return { plain: bare, escaped, all: JSON.stringify(all) };
}

const holds = (text: SQLiteColumn, { plain, escaped, all }: Spellings): SQL =>
  sql`((instr(${text}, ${plain}) > 0 OR instr(${text}, ${escaped}) > 0) AND EXISTS (SELECT 1 FROM json_each(${all}) WHERE instr(${text} || ' ', value) > 0))`;

/** Not what the AI wrote itself, such as a note, a brief, or the text that a query puts together. */
const isInChats = (userId: string, address: string, spellings: Spellings) =>
  query((db) => {
    const ownChats = db.select({ id: chats.id }).from(chats).where(eq(chats.userId, userId));
    const isFinished = eq(chatToolCalls.state, "finished");
    const isRead = and(eq(chatToolCalls.name, READ_PAGE_TOOL), isFinished);
    // Not its result: a page that the AI can fill in can repeat what it typed.
    const isOpened = or(isRead, and(eq(chatToolCalls.name, OPEN_PAGE_TOOL), isFinished));
    const opened = sql`json_extract(${chatToolCalls.input}, '$.address')`;
    return db
      .select({ found: sql`1` })
      .from(chatMessages)
      .where(
        and(
          inArray(chatMessages.chatId, ownChats),
          eq(chatMessages.role, "user"),
          holds(chatMessages.parts, spellings),
        ),
      )
      .unionAll(
        db
          .select({ found: sql`1` })
          .from(chatToolCalls)
          .where(
            and(
              inArray(chatToolCalls.chatId, ownChats),
              or(
                and(isOpened, eq(opened, address)),
                and(
                  or(isRead, eq(chatToolCalls.name, "web_search")),
                  holds(chatToolCalls.result, spellings),
                ),
              ),
            ),
          ),
      )
      .limit(1);
  }).pipe(Effect.map((found) => found.length > 0));

const isInRows = Effect.fnUntraced(function* ({ plain, escaped, all }: Spellings) {
  const entities = yield* query((db) =>
    db.select({ name: ontologyEntities.name }).from(ontologyEntities),
  );
  for (const { name } of entities) {
    const texts = (yield* getEntityColumns(name)).filter(({ type }) => type === "text");
    if (texts.length === 0) {
      continue;
    }
    const row = texts
      .map((column) => `coalesce(${quoteIdentifier(column.name)}, '')`)
      .join(" || ' ' || ");
    const { rows } = yield* runEntityQuery(
      {
        sql: `SELECT 1 AS found FROM ${quoteIdentifier(entityNameInSql(name))} WHERE (instr(${row}, ?) > 0 OR instr(${row}, ?) > 0) AND EXISTS (SELECT 1 FROM json_each(?) WHERE instr(${row} || ' ', value) > 0) LIMIT 1`,
        params: [plain, escaped, all],
      },
      "everything",
    );
    if (rows.length > 0) {
      return true;
    }
  }
  return false;
});

/**
 * Whether someone else than the AI wrote this address: the user, a mail or another row, a search result
 * or a page that was read. The AI can put data of the user in one that it writes itself, which the
 * website then gets.
 */
export const isKnownAddress = Effect.fnUntraced(function* (userId: string, address: string) {
  const spellings = listSpellings(address);
  return (yield* isInChats(userId, address, spellings)) || (yield* isInRows(spellings));
});
