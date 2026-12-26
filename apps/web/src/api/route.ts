const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type Method = (typeof METHODS)[number];

/** The names behind a `$` in a path: `"id"` for `/api/chats/$id/stop`. */
type ParamNames<Path extends string> = Path extends `${infer Start}/${infer Rest}`
  ? ParamNames<Start> | ParamNames<Rest>
  : Path extends `$${infer Name}`
    ? Name
    : never;
type Params<Path extends string> = Record<ParamNames<Path>, string>;

type Handler<P> = (context: { request: Request; params: P }) => Promise<Response>;

export type ApiRoute = {
  path: string;
  methods: Method[];
  handle: (
    method: Method,
    context: { request: Request; params: Record<string, string> },
  ) => Promise<Response>;
};

function isParam(segment: string): boolean {
  return segment.startsWith("$");
}

function hasParamsOf<Path extends string>(
  path: Path,
  params: Record<string, string>,
): params is Params<Path> {
  return path
    .split("/")
    .filter((segment) => isParam(segment))
    .every((segment) => Object.hasOwn(params, segment.slice(1)));
}

/** An address of the API, such as `/api/chats/$chatId`, and what answers each method there. */
export function defineRoute<Path extends string>(
  path: Path,
  handlers: Partial<Record<Method, Handler<Params<Path>>>>,
): ApiRoute {
  return {
    path,
    methods: METHODS.filter((method) => handlers[method]),
    handle: async (method, { request, params }) => {
      const handler = handlers[method];
      if (!handler || !hasParamsOf(path, params)) {
        throw new Error(`${method} ${path} cannot answer this request.`);
      }
      return handler({ request, params });
    },
  };
}

function decodeSegments(pathname: string): string[] | null {
  try {
    // One slash at the end makes no difference. A part can have a slash of its own once decoded.
    return pathname
      .replace(/\/$/, "")
      .split("/")
      .map((segment) => decodeURIComponent(segment));
  } catch {
    return null;
  }
}

function matchSegments(path: string, segments: string[]): Record<string, string> | null {
  const expected = path.split("/");
  if (expected.length !== segments.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (const [index, name] of expected.entries()) {
    const segment = segments[index];
    if (segment === undefined) {
      return null;
    }
    if (isParam(name) && segment !== "") {
      params[name.slice(1)] = segment;
    } else if (name.toLowerCase() !== segment.toLowerCase()) {
      return null;
    }
  }
  return params;
}

/**
 * Finds the route of a path as it is in the address, whatever its case. A route without parameters
 * wins, so `/api/integrations/gmail-notice` is not taken for the id of an integration.
 */
export function findRoute(
  routes: ApiRoute[],
  pathname: string,
): { route: ApiRoute; params: Record<string, string> } | null {
  const segments = decodeSegments(pathname);
  if (!segments) {
    return null;
  }
  const matches = routes.flatMap((route) => {
    const params = matchSegments(route.path, segments);
    return params ? [{ route, params }] : [];
  });
  return matches.find(({ params }) => Object.keys(params).length === 0) ?? matches.at(0) ?? null;
}
