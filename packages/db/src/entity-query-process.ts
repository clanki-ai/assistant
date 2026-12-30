/**
 * Reads the rows of entities for `entity-queries.ts`, also with SQL that nobody has checked. It is a
 * process, because nothing else stops a statement that has started. That also keeps the SQLite of
 * Node away from libSQL: two copies of SQLite in one process break each other's locks on the database.
 */
import { constants, DatabaseSync, type StatementSync } from "node:sqlite";
import { Worker } from "node:worker_threads";

import * as Schema from "effect/Schema";

import {
  type EntityQuery,
  type EntityQueryAnswer,
  entityQuerySchema,
} from "./entity-query-messages.ts";
import { entityNameInSql, quoteIdentifier } from "./raw-sql.ts";

const MAX_ROWS = 5_000;
const MAX_MEMORY_BYTES = 100_000_000;
const BUSY_TIMEOUT_MS = 1_000;
/** SQLite marks functions with it that do more than calculate, such as `load_extension()`. */
const SQLITE_DIRECTONLY = 0x80_000;

// Its input ends with the server, however that dies. This thread would not notice during a query.
// oxlint-disable-next-line no-new -- it lives as long as this process
new Worker(
  `require("node:fs").readSync(0, Buffer.alloc(1)); process.kill(process.pid, "SIGKILL");`,
  { eval: true },
);

class Refusal extends Error {}

type Entities = EntityQuery["entities"];

/** Of one value or row. Node 26 has only this one, because its SQLite does not count its memory. */
const limits = { length: MAX_MEMORY_BYTES };

/** Refuses all but reading. Which tables is for `checkNames()` and `findEntities()`. */
function restrict(db: DatabaseSync) {
  const unsafeFunctions = new Set(
    db
      .prepare("SELECT name FROM pragma_function_list WHERE flags & ?")
      .all(SQLITE_DIRECTONLY)
      .map(({ name }) => name),
  );
  const outcome = { refusal: "" };
  const refuse = (reason: string) => {
    outcome.refusal ||= reason;
    return constants.SQLITE_DENY;
  };

  db.setAuthorizer((action, _, name) => {
    switch (action) {
      case constants.SQLITE_SELECT:
      case constants.SQLITE_RECURSIVE:
      case constants.SQLITE_READ:
        return constants.SQLITE_OK;
      case constants.SQLITE_FUNCTION:
        return unsafeFunctions.has((name ?? "").toLowerCase())
          ? refuse(`The query may not use the function "${name}".`)
          : constants.SQLITE_OK;
      default:
        return refuse("The query may only read rows, with one SELECT statement.");
    }
  });
  return outcome;
}

/** Prepares a query, and says what is wrong with it when that fails. */
function prepare(db: DatabaseSync, sql: string): StatementSync {
  const outcome = restrict(db);
  try {
    return db.prepare(sql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const [, unknown] = /^no such table: (.*)$/su.exec(message) ?? [];
    throw new Refusal(
      outcome.refusal || (unknown === undefined ? message : describeRefusal(`"${unknown}"`)),
      { cause: error },
    );
  }
}

const hasOwnName = ({ name, tableName }: Entities[number]) => tableName === entityNameInSql(name);

/**
 * Lets SQLite read the query in an empty database, where only the names of `entities` exist. A query
 * that names anything else fails there, in the same way whether that exists or not. The plan cannot
 * tell the name of an entity from that of its table, and it leaves out a table that adds nothing.
 */
function checkNames(db: DatabaseSync, sql: string, entities: Entities): void {
  const readColumns = db.prepare("SELECT name FROM pragma_table_info(?)");
  const names = new DatabaseSync(":memory:", { limits });
  try {
    for (const entity of entities) {
      const columns = readColumns
        .all(entity.tableName)
        .map(({ name }) => quoteIdentifier(String(name)));
      // In the same place as in the real database, so that both find the same with "main.".
      const place = hasOwnName(entity) ? "main" : "temp";
      const name = quoteIdentifier(entityNameInSql(entity.name));
      names.exec(`CREATE TABLE ${place}.${name} (${columns.join(", ")})`);
    }
    prepare(names, sql);
  } finally {
    names.close();
  }
}

/** Only where they differ, because a view has no `rowid`, which older apps can use. */
function nameTables(db: DatabaseSync, entities: Entities): void {
  for (const { name, tableName } of entities.filter((entity) => !hasOwnName(entity))) {
    db.exec(
      `CREATE TEMP VIEW ${quoteIdentifier(entityNameInSql(name))} AS SELECT * FROM main.${quoteIdentifier(tableName)}`,
    );
  }
}

type Values = Array<string | number | bigint | null>;

/** The steps in which SQLite opens something to read, whether a table or a list of its own. */
function explainOpens(db: DatabaseSync, sql: string, values: Values = []) {
  return db
    .prepare(`EXPLAIN ${sql}`)
    .all(...values)
    .filter(({ opcode }) => /open/iu.test(String(opcode)));
}

const describeRefusal = (what: string) =>
  `The query may not read ${what}. It may read only the tables of entities, which are named "entity_" and then the name of the entity.`;

/**
 * Finds the entities that a query reads by the tables that its plan opens, also through a view, and
 * refuses all other tables. The authorizer cannot do this: SQLite does not tell it of a table when a
 * query only names its columns in USING, or not at all with NATURAL JOIN.
 */
function findEntities(
  db: DatabaseSync,
  { sql, values, entities }: { sql: string; values: Values; entities: Entities },
): string[] {
  const roots = db.prepare("SELECT rootpage, tbl_name FROM sqlite_schema WHERE rootpage > 0").all();
  // The plan names a table by the page where it or one of its indexes begins.
  const tableAt = new Map(roots.map(({ rootpage, tbl_name: name }) => [rootpage, String(name)]));
  const names = new Map(entities.map(({ name, tableName }) => [tableName, name]));
  // SQLite makes these from a value, such as a list in a column. The plan has their address in memory.
  const jsonTables = new Set(
    explainOpens(db, "SELECT * FROM json_each('[]'), json_tree('[]')").map(({ p4 }) => p4),
  );

  const found = new Set<string>();
  for (const { opcode, p2: page, p3: database, p4 } of explainOpens(db, sql, values)) {
    switch (opcode) {
      case "OpenRead":
      case "ReopenIdx": {
        // Database 0 is ours, and 1 has the temporary tables.
        const table = database === 0 ? tableAt.get(page) : undefined;
        const name = table === undefined ? undefined : names.get(table);
        if (name === undefined) {
          throw new Refusal(describeRefusal(table === undefined ? "the schema" : "that table"));
        }
        found.add(name);
        break;
      }
      case "VOpen":
        if (!jsonTables.has(p4)) {
          throw new Refusal(describeRefusal("a table that SQLite makes itself"));
        }
        break;
      // Lists that SQLite fills with what it has read.
      case "OpenAutoindex":
      case "OpenDup":
      case "OpenEphemeral":
      case "OpenPseudo":
      case "SorterOpen":
        break;
      default:
        throw new Refusal(describeRefusal(`with the step ${String(opcode)}`));
    }
  }
  return [...found].toSorted();
}

function checkStatement(statement: StatementSync, sql: string): void {
  const rest = sql.slice(statement.sourceSQL.length);
  if (rest.replaceAll(/--.*|\/\*[\s\S]*?\*\/|[\s;]/gu, "") !== "") {
    throw new Refusal("The query may have only one statement.");
  }
  const names = statement.columns().map(({ name }) => name);
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated !== undefined) {
    throw new Refusal(
      `The answer has more than one column "${repeated}". Give each its own name with AS.`,
    );
  }
}

function readRows(statement: StatementSync, values: Values, maxCharacters: number) {
  const rows = [];
  let characters = 0;
  for (const row of statement.iterate(...values)) {
    const blob = Object.entries(row).find(([, value]) => value instanceof Uint8Array);
    if (blob) {
      throw new Refusal(`The column "${blob[0]}" is binary. Read it with hex().`);
    }
    rows.push(row);
    characters += JSON.stringify(row).length;
    if (rows.length > MAX_ROWS) {
      throw new Refusal(
        `The answer has more than ${MAX_ROWS} rows. Use LIMIT, or let the query summarize them.`,
      );
    }
    if (characters > maxCharacters) {
      throw new Refusal(
        `The answer has more than ${maxCharacters} characters. Read fewer columns or rows.`,
      );
    }
  }
  return rows;
}

function runQuery({ file, sql, params, maxCharacters, entities }: EntityQuery): unknown {
  // SQLite gets a number of JavaScript as 1.0, and `7 || ' days'` would be "7.0 days".
  const values = params.map((value) =>
    typeof value === "boolean" || Number.isSafeInteger(value) ? BigInt(Number(value)) : value,
  );
  const db = new DatabaseSync(file, {
    readOnly: true,
    timeout: BUSY_TIMEOUT_MS,
    limits,
  });
  try {
    db.exec(`PRAGMA hard_heap_limit = ${MAX_MEMORY_BYTES}`);
    // The tables cannot change between the look at the plan and the query.
    db.exec("BEGIN");
    try {
      checkNames(db, sql, entities);
      nameTables(db, entities);
      const statement = prepare(db, sql);
      checkStatement(statement, sql);
      const found = findEntities(db, { sql, values, entities });
      return { rows: readRows(statement, values, maxCharacters), entities: found };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { refusal: message } satisfies EntityQueryAnswer;
    }
  } finally {
    db.close();
  }
}

const parseQuery = Schema.decodeUnknownSync(entityQuerySchema);

process.on("message", (message) => {
  const query = parseQuery(message);
  // oxlint-disable-next-line node/no-process-env -- SQLite reads its time zone here
  process.env.TZ = query.timeZone;
  process.send?.(runQuery(query));
});
