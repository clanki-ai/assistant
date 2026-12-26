import { ruleTester } from "../testing/rule-tester.ts";
import { rowsOnlyWrites } from "./rows-only-writes.ts";

ruleTester.run("rows-only-writes", rowsOnlyWrites, {
  valid: [
    "db.all(sql`SELECT * FROM film`);",
    "db.run(sql`CREATE TABLE film (title TEXT)`);",
    "db.run(sql.raw());",
    "const text = `INSERT INTO film`;",
  ],
  invalid: [
    { code: "db.run(sql`INSERT INTO film VALUES (1)`);", errors: [{ message: /rows module/ }] },
    { code: "db.run(sql`\n  delete from film`);", errors: 1 },
    { code: "db.run(sql.raw('UPDATE film SET title = 1'));", errors: 1 },
  ],
});
