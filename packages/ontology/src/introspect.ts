import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { EntityColumn } from "@clanki/contracts/ontology/types";
import { query } from "@clanki/db/service";
import { trustRows } from "@clanki/db/trust-rows";

import { entityTableSql } from "./ddl.ts";

/** The types that `ddl.ts` gives the columns. A boolean is saved as an integer. */
const COLUMN_TYPES = { TEXT: "text", INTEGER: "integer", REAL: "real" } as const;

type TableInfoRow = { name: string; type: keyof typeof COLUMN_TYPES; notnull: number };

export const getEntityColumns = (entityName: string) =>
  Effect.map(
    query((db) => db.all(sql.raw(`PRAGMA table_info(${entityTableSql(entityName)})`))),
    (rows) =>
      trustRows<TableInfoRow>(rows).map((row): EntityColumn => ({
        name: row.name,
        type: COLUMN_TYPES[row.type],
        required: row.notnull === 1,
      })),
  );
