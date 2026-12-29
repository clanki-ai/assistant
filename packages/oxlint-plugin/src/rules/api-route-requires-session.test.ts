import { ruleTester } from "../testing/rule-tester.ts";
import { apiRouteRequiresSession } from "./api-route-requires-session.ts";

const importDefine = `import { defineRoute } from "#/api/route.ts";`;
const route = "export const filmsRoute = defineRoute(filmsApi, { GET: () => listFilms() });";
const list = "apps/server/src/api/routes.ts";
const importFilms = `import { filmsRoute } from "./routes/films.ts";`;

ruleTester.run("api-route-requires-session", apiRouteRequiresSession, {
  valid: [
    `${importDefine} ${route}`,
    { filename: list, code: `${importFilms} export const routes = [filmsRoute];` },
  ],
  invalid: [
    ...[
      `import { defineRoute } from "./films-helpers.ts"; ${route}`,
      `import { defineOpenRoute as defineRoute } from "#/api/route.ts"; ${route}`,
      `const defineRoute = (api, handlers) => ({ ...api, handlers }); ${route}`,
      `${importDefine} export const filmsRoute = { path: "/api/films", methods: ["GET"], handle };`,
      `${importDefine} export const filmsRoute = { ...defineRoute(filmsApi, handlers), handle };`,
      `const filmsRoute = { path: "/api/films", methods: ["GET"], handle }; export { filmsRoute };`,
    ].map((code) => ({ code, errors: [{ message: /^Write an API route as/ }] })),
    ...["{ path, methods, handle }", "...others", "otherRoute"].map((element) => ({
      filename: list,
      code: `${importFilms} export const routes = [filmsRoute, ${element}];`,
      errors: [{ message: /^Write an API route as/ }],
    })),
  ],
});
