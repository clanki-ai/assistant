import { describe, expect, it } from "vite-plus/test";

import { buildAddColumnSql, buildAddForeignKeyColumnSql, buildCreateTableSql } from "./ddl.ts";

describe("ontology ddl", () => {
  it("builds create table sql with default id column", () => {
    expect(buildCreateTableSql("person", [{ name: "email", type: "text", required: true }])).toBe(
      'CREATE TABLE "person" ("id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, "email" TEXT NOT NULL)',
    );
  });

  it("builds add column sql", () => {
    expect(buildAddColumnSql("person", { name: "age", type: "integer", required: false })).toBe(
      'ALTER TABLE "person" ADD COLUMN "age" INTEGER',
    );

    expect(buildAddColumnSql("person", { name: "email", type: "text", required: true })).toBe(
      'ALTER TABLE "person" ADD COLUMN "email" TEXT NOT NULL',
    );
  });

  it("builds foreign key column sql", () => {
    expect(buildAddForeignKeyColumnSql("person", "company_id", "company", false)).toBe(
      'ALTER TABLE "person" ADD COLUMN "company_id" INTEGER REFERENCES "company"("id")',
    );
  });
});
