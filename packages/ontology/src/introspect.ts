import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { ColumnRecord } from "@clanki/contracts/ontology/types";
import { trustRows } from "@clanki/db/raw-sql";
import { ontologyColumns, ontologyEntities } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

const COLUMN_TYPES = {
  TEXT: "text",
  INTEGER: "integer",
  REAL: "real",
  BOOLEAN: "boolean",
  DATE: "date",
  DATETIME: "datetime",
} as const;

type ColumnRow = {
  name: string;
  type: keyof typeof COLUMN_TYPES;
  notnull: number;
  description: string | null;
  is_managed: number | null;
};

export const getEntityColumns = (entityName: string) =>
  Effect.map(
    query((db) =>
      db.all(sql`
        SELECT info.name, info.type, info."notnull", known.description, known.is_managed
        FROM ${ontologyEntities} AS entity
        JOIN pragma_table_info(entity.table_name) AS info
        LEFT JOIN ${ontologyColumns} AS known
          ON known.entity_id = entity.id AND known.name = info.name
        WHERE entity.name = ${entityName}
        ORDER BY info.cid`),
    ),
    (rows) =>
      trustRows<ColumnRow>(rows).map((row): ColumnRecord => ({
        name: row.name,
        type: COLUMN_TYPES[row.type],
        required: row.notnull === 1,
        description: row.description,
        isManaged: row.is_managed === 1,
      })),
  );
