import { ruleTester } from "../testing/rule-tester.ts";
import { apiRouteRequiresSession } from "./api-route-requires-session.ts";

const route = (handler: string) =>
  `export const Route = createFileRoute("/api/films")({ server: { handlers: { GET: ${handler} } } });`;

ruleTester.run("api-route-requires-session", apiRouteRequiresSession, {
  valid: [
    route("({ request }) => runAuthenticatedApiHandler(request, async () => apiSuccess([]))"),
    route(
      "({ request }) => runApiHandler(async () => { const userId = await requireUserId(request); return apiSuccess(userId); })",
    ),
    route(
      "({ request }) => runApiHandler(async () => { const { id } = await requireSession(request); return apiSuccess(id); })",
    ),
    route("({ request }) => runDesktopApiHandler(request, async () => apiSuccess([]))"),
  ],
  invalid: [
    {
      code: route("({ request }) => runApiHandler(async () => apiSuccess([]))"),
      errors: [{ message: /^Check the session in this handler/ }],
    },
  ],
});
