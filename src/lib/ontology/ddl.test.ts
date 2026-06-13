import { describe, expect, it } from "vitest";

import {
  buildAddColumnSql,
  buildAddForeignKeyColumnSql,
  buildCreateTableSql,
  linkColumnName,
} from "./ddl.ts";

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

  it("derives link column names", () => {
    expect(linkColumnName("employer")).toBe("employer_id");
  });
});
