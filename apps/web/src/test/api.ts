import { requestHandler } from "@tanstack/react-start/server";
import { z } from "zod";

type Handler = (context: { request: Request; params: Record<string, string> }) => Promise<Response>;

/** Calls a handler of an API route, the way the router does. */
export async function callApi(
  route: { options: { server?: { handlers?: unknown } } },
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  options: { params?: Record<string, string>; body?: unknown } = {},
): Promise<Response> {
  const handler = z.record(z.string(), z.custom<Handler>()).parse(route.options.server?.handlers)[
    method
  ];
  if (!handler) {
    throw new Error(`The route has no handler for ${method}.`);
  }
  const { params = {}, body } = options;
  return requestHandler((request) => handler({ request, params }))(
    new Request("http://localhost/api", {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {},
  );
}
