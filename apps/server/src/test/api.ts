import type { ApiRoute } from "#/api/route.ts";

export async function callApi(
  route: ApiRoute,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  options: {
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<Response> {
  const { params = {}, query = {}, body, signal } = options;
  const request = new Request(`http://localhost/api?${new URLSearchParams(query).toString()}`, {
    method,
    ...(signal && { signal }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return route.handle(method, { request, params });
}
