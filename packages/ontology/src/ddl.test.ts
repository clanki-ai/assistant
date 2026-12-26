import { describe, expect, it } from "vite-plus/test";

import { buildAddColumnSql, buildAddForeignKeyColumnSql, buildCreateTableSql } from "./ddl.ts";

describe("ontology ddl", () => {
  it("builds create table sql with default id column", () => {
    expect(buildCreateTableSql("person", [{ name: "email", type: "text", required: true }])).toBe(
      'CREATE TABLE "entity_person" ("id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, "email" TEXT NOT NULL)',
    );
  });

  it("builds add column sql", () => {
    expect(buildAddColumnSql("person", { name: "age", type: "integer", required: false })).toBe(
      'ALTER TABLE "entity_person" ADD COLUMN "age" INTEGER',
    );

    expect(buildAddColumnSql("person", { name: "email", type: "text", required: true })).toBe(
      'ALTER TABLE "entity_person" ADD COLUMN "email" TEXT NOT NULL',
    );
  });

  it("builds foreign key column sql", () => {
    expect(buildAddForeignKeyColumnSql("person", "company_id", "company", false)).toBe(
      'ALTER TABLE "entity_person" ADD COLUMN "company_id" INTEGER REFERENCES "entity_company"("id")',
    );
  });
});
