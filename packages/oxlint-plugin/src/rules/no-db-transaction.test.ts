import { ruleTester } from "../testing/rule-tester.ts";
import { noDbTransaction } from "./no-db-transaction.ts";

ruleTester.run("no-db-transaction", noDbTransaction, {
  valid: ["await db.batch([a, b]);", "const transaction = await client.transaction('write');"],
  invalid: [
    { code: "await db.transaction(async (tx) => {});", errors: [{ message: /db\.batch\(\)/ }] },
    { code: "await database.db.transaction(function () {});", errors: 1 },
  ],
});
