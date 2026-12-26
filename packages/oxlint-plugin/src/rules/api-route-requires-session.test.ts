import { ruleTester } from "../testing/rule-tester.ts";
import { apiRouteRequiresSession } from "./api-route-requires-session.ts";

const route = (handler: string) =>
  `export const filmsRoute = defineRoute(filmsApi, { GET: ${handler} });`;

const checked = "({ request }) => runAuthenticatedApiHandler(request, async () => apiSuccess([]))";
const list = "apps/server/src/api/routes.ts";
const importFilms = `import { filmsRoute } from "./routes/films.ts";`;

ruleTester.run("api-route-requires-session", apiRouteRequiresSession, {
  valid: [
    route(checked),
    route(
      "({ request }) => runApiHandler(async () => { const userId = await requireUserId(request); return apiSuccess(userId); })",
    ),
    route(
      "({ request }) => runApiHandler(async () => { const { id } = await requireSession(request); return apiSuccess(id); })",
    ),
    route("({ request }) => runDesktopApiHandler(request, async () => apiSuccess([]))"),
    route("({ request }) => runAuthenticatedApiEffect(request, () => listFilms())"),
    { filename: list, code: `${importFilms} export const routes = [filmsRoute];` },
  ],
  invalid: [
    {
      code: route("({ request }) => runApiHandler(async () => apiSuccess([]))"),
      errors: [{ message: /^Check the session in this handler/ }],
    },
    ...[
      `const handlers = { GET: ${checked} }; export const filmsRoute = defineRoute(filmsApi, handlers);`,
      `export const filmsRoute = defineRoute(filmsApi, { ...handlers });`,
      `const GET = ${checked}; export const filmsRoute = defineRoute(filmsApi, { GET });`,
      `const define = defineRoute;`,
      `import { defineRoute as define } from "#/api/route.ts";`,
      `export const filmsRoute = { path: "/api/films", methods: ["GET"], handle };`,
      `const filmsRoute = { path: "/api/films", methods: ["GET"], handle }; export { filmsRoute };`,
    ].map((code) => ({ code, errors: [{ message: /^Write an API route as/ }] })),
    ...["{ path, methods, handle }", "...others", "otherRoute"].map((element) => ({
      filename: list,
      code: `${importFilms} export const routes = [filmsRoute, ${element}];`,
      errors: [{ message: /^Write an API route as/ }],
    })),
  ],
});
