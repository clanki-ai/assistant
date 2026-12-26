import {
  METHODS,
  type ApiContract,
  type EndpointTypes,
  type Method,
  type PathParams,
} from "@clanki/contracts/api/contract";
import {
  ApiResponse,
  parseBody,
  parseQuery,
  writeAnswer,
  type ApiErrorResponse,
} from "#/lib/api/response.ts";

/** `ApiResponse` holds its data, which is compared with the schema. Of `notJson` nothing is known. */
type Answer<Data> = [Data] extends [never] ? Response : ApiResponse<Data> | ApiErrorResponse;

type Context<Path extends string, T extends EndpointTypes> = {
  request: Request;
  params: PathParams<Path>;
  /** Checks the session again, which can end while the sender holds back the rest of the body. */
  readBody: (maxBytes?: number) => ReturnType<typeof parseBody<T["body"]>>;
  readQuery: () => ReturnType<typeof parseQuery<T["query"]>>;
};

type Handlers<Path extends string, Types extends Record<keyof Types, EndpointTypes>> = {
  [M in keyof Types]: (context: Context<Path, Types[M]>) => Promise<Answer<Types[M]["data"]>>;
};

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
): params is PathParams<Path> {
  return path
    .split("/")
    .filter((segment) => isParam(segment))
    .every((segment) => Object.hasOwn(params, segment.slice(1)));
}

function hasMethod<Endpoints extends object>(
  endpoints: Endpoints,
  method: PropertyKey,
): method is keyof Endpoints {
  return Object.hasOwn(endpoints, method);
}

/** What answers each method of a contract. Clients call it through the same contract. */
export function defineRoute<Path extends string, Types extends Record<keyof Types, EndpointTypes>>(
  { path, endpoints }: ApiContract<Path, Types>,
  handlers: Handlers<Path, Types>,
): ApiRoute {
  return {
    path,
    methods: METHODS.filter((method) => hasMethod(endpoints, method)),
    handle: async (method, { request, params }) => {
      if (!hasMethod(endpoints, method) || !hasParamsOf(path, params)) {
        throw new Error(`${method} ${path} cannot answer this request.`);
      }
      const { data, body, query } = endpoints[method];
      const answer = await handlers[method]({
        request,
        params,
        readBody: (maxBytes) => parseBody(request, body, maxBytes),
        readQuery: () => parseQuery(query, new URL(request.url).searchParams),
      });
      return answer instanceof ApiResponse ? writeAnswer(answer, data) : answer;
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
 * wins, so `/api/films/newest` is not taken for the id of a film.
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
