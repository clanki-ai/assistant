import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { EntityColumn } from "@clanki/contracts/ontology/types";
import { query } from "@clanki/db/service";
import { trustRows } from "@clanki/db/trust-rows";

import { entityTableSql } from "./ddl.ts";
import type { TableColumnInfo } from "./row-validation.ts";
import { sqliteTypeToColumnType } from "./sqlite-type.ts";

type TableInfoRow = {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
};

const readTableInfo = (entityName: string) =>
  Effect.map(
    query((db) => db.all(sql.raw(`PRAGMA table_info(${entityTableSql(entityName)})`))),
    (rows) => trustRows<TableInfoRow>(rows),
  );

export const getEntityColumns = (entityName: string) =>
  Effect.map(readTableInfo(entityName), (rows) =>
    rows.map((row): EntityColumn => ({
      name: row.name,
      type: sqliteTypeToColumnType(row.type),
      required: row.notnull === 1,
    })),
  );

export const getTableColumns = (entityName: string) =>
  Effect.map(readTableInfo(entityName), (rows) =>
    rows.map((row): TableColumnInfo => ({
      name: row.name,
      sqlType: row.type,
      notNull: row.notnull === 1,
      defaultValue: row.dflt_value,
      primaryKey: row.pk === 1,
    })),
  );
