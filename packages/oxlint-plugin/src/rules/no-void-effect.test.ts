import { ruleTester } from "../testing/rule-tester.ts";
import { noVoidEffect } from "./no-void-effect.ts";

ruleTester.run("no-void-effect", noVoidEffect, {
  valid: ["void follow().catch(report);", "process.on('SIGINT', () => void shutdown());"],
  invalid: [
    { code: "void findChatRow(chatId, userId);", errors: [{ message: /yield\*/ }] },
    { code: "Effect.sync(() => void findChatRow(chatId, userId));", errors: 1 },
  ],
});
