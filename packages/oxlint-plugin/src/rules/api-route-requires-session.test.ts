import { ruleTester } from "../testing/rule-tester.ts";
import { apiRouteRequiresSession } from "./api-route-requires-session.ts";

const importChecks = `
  import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
  import { runAuthenticatedApiEffect, runDesktopApiEffect } from "#/lib/api/effect.ts";
`;
const route = (handler: string, imports = importChecks) =>
  `${imports} export const filmsRoute = defineRoute(filmsApi, { GET: ${handler} });`;

const checked = "({ request }) => runAuthenticatedApiHandler(request, async () => apiSuccess([]))";
const list = "apps/server/src/api/routes.ts";
const importFilms = `import { filmsRoute } from "./routes/films.ts";`;

ruleTester.run("api-route-requires-session", apiRouteRequiresSession, {
  valid: [
    route(checked),
    route("({ request }) => runDesktopApiEffect(request, () => listFilms())"),
    route("({ request }) => runAuthenticatedApiEffect(request, () => listFilms())"),
    route("async ({ request }) => runAuthenticatedApiEffect(request, (userId) => find(userId))"),
    { filename: list, code: `${importFilms} export const routes = [filmsRoute];` },
  ],
  invalid: [
    ...[
      "({ request }) => runApiHandler(async () => apiSuccess([]))",
      "({ request }) => runApiEffect(listFilms())",
      // Each of these can do its work without the outcome of the check.
      "({ request }) => runApiEffect(Effect.gen(function* () { requireSession(request); return apiSuccess([]); }))",
      "({ request }) => runApiEffect(Effect.gen(function* () { yield* Effect.exit(requireSession(request)); return apiSuccess([]); }))",
      "({ request }) => runApiHandler(async () => { void runEffect(requireSession(request)); return apiSuccess([]); })",
      "({ request }) => { void runAuthenticatedApiEffect(request, () => listFilms()); return apiSuccess([]); }",
      "({ request }) => { deleteFilms(); return runAuthenticatedApiEffect(request, () => listFilms()); }",
      "({ request }) => runAuthenticatedApiEffect(request, () => listFilms()) && apiSuccess([])",
      "({ request }) => runAuthenticatedApiEffect(withSessionOf(owner), () => listFilms())",
      // Each of these begins its work before the check.
      "({ request }) => runDesktopApiEffect(request, after(runEffect(deleteFilms())))",
      "({ request }) => runDesktopApiEffect(request, () => listFilms(), runEffect(deleteFilms()))",
      "({ request, films = runEffect(deleteFilms()) }) => runDesktopApiEffect(request, () => films)",
    ].map((handler) => ({
      code: route(handler),
      errors: [{ message: /^Check the session in this handler/ }],
    })),
    ...[
      `import { runAuthenticatedApiEffect as runDesktopApiEffect } from "#/lib/api/effect.ts";`,
      `import { runDesktopApiEffect } from "./films-helpers.ts";`,
      `const runDesktopApiEffect = (request, work) => runApiEffect(work());`,
    ].map((imports) => ({
      code: route("({ request }) => runDesktopApiEffect(request, () => listFilms())", imports),
      errors: [{ message: /^Check the session in this handler/ }],
    })),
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
