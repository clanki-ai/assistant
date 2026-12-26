import { join } from "node:path";

import { ruleTester } from "../testing/rule-tester.ts";
import { noRequestOutsideClient } from "./no-request-outside-client.ts";

const web = join(import.meta.dirname, "../../../../apps/web");
const mobile = join(web, "../mobile");
const filename = join(web, "src/components/Films.tsx");
const request = `fetch("/api/films");`;

ruleTester.run("no-request-outside-client", noRequestOutsideClient, {
  valid: [
    { filename, code: `apiRequest("/api/films", filmsSchema);` },
    { filename, code: "void refetch();" },
    { filename, code: "collection.fetch(); queryClient.fetchQuery(films);" },
    { filename: join(web, "src/lib/api/client.ts"), code: request },
    { filename: join(mobile, "src/lib/api/client.ts"), code: request },
    {
      filename: join(web, "src/components/chat/use-chat.ts"),
      code: `const events = new EventSource("/api/chats/1/events");`,
    },
    { filename: join(web, "src/components/Films.test.tsx"), code: request },
    { filename: join(web, "../server/src/lib/mail.ts"), code: request },
    { filename: join(web, "public/service-worker.js"), code: request },
  ],
  invalid: [
    {
      filename,
      code: request,
      errors: [{ message: /^Make requests through `lib\/api\/client\.ts`/ }],
    },
    { filename, code: `window.fetch("/api/films");`, errors: 1 },
    { filename, code: `navigator.sendBeacon("/api/films");`, errors: 1 },
    { filename, code: `const events = new EventSource("/api/films");`, errors: 1 },
    { filename, code: "const old = new XMLHttpRequest();", errors: 1 },
    { filename, code: `const socket = new WebSocket("/api/films");`, errors: 1 },
    { filename: join(web, "src/client.tsx"), code: request, errors: 1 },
    { filename: join(mobile, "src/app/index.tsx"), code: request, errors: 1 },
  ],
});
