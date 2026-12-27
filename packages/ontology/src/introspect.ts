import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { ColumnRecord } from "@clanki/contracts/ontology/types";
import { entityTableName } from "@clanki/db/entity-tables";
import { ontologyColumns, ontologyEntities } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { trustRows } from "@clanki/db/trust-rows";

const COLUMN_TYPES = {
  TEXT: "text",
  INTEGER: "integer",
  REAL: "real",
  BOOLEAN: "boolean",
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
        FROM pragma_table_info(${entityTableName(entityName)}) AS info
        LEFT JOIN ${ontologyEntities} AS entity ON entity.name = ${entityName}
        LEFT JOIN ${ontologyColumns} AS known
          ON known.entity_id = entity.id AND known.name = info.name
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
