import type { ApiRoute } from "#/api/route.ts";

export async function callApi(
  route: ApiRoute,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  options: { params?: Record<string, string>; body?: unknown; signal?: AbortSignal } = {},
): Promise<Response> {
  const { params = {}, body, signal } = options;
  const request = new Request("http://localhost/api", {
    method,
    ...(signal && { signal }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return route.handle(method, { request, params });
}
