import { ruleTester } from "../testing/rule-tester.ts";
import { noVoidEffect } from "./no-void-effect.ts";

ruleTester.run("no-void-effect", noVoidEffect, {
  valid: [
    "void follow().catch(report);",
    "process.on('SIGINT', () => void shutdown());",
    {
      code: "import { deleteChat } from '@clanki/client/data/chats'; void navigate(deleteChat);",
      options: [{ from: "@clanki/client/" }],
    },
  ],
  invalid: [
    { code: "void findChatRow(chatId, userId);", errors: [{ message: /yield\*/ }] },
    { code: "Effect.sync(() => void findChatRow(chatId, userId));", errors: 1 },
    {
      code: "import { deleteChat } from '@clanki/client/data/chats'; void deleteChat(chatId);",
      options: [{ from: "@clanki/client/" }],
      errors: 1,
    },
  ],
});
