import type { ApiRoute } from "#/api/route.ts";

/** Calls a handler of an API route, the way `createApp()` does. */
export async function callApi(
  route: ApiRoute,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  options: { params?: Record<string, string>; body?: unknown } = {},
): Promise<Response> {
  const { params = {}, body } = options;
  const request = new Request("http://localhost/api", {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return route.handle(method, { request, params });
}
