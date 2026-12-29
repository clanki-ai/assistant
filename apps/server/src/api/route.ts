import {
  METHODS,
  type ApiContract,
  type EndpointTypes,
  type Method,
  type ParamNames,
} from "@clanki/contracts/api/contract";
import { getLastChange } from "@clanki/db/changes";
import * as Effect from "effect/Effect";

import type { Callers } from "#/lib/api/authenticated.ts";
import { runForCaller, type TaggedAppError } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { parseBody, parseQuery, writeAnswer, type ApiResponse } from "#/lib/api/response.ts";
import { getAccess, type AccessOf } from "#/lib/auth-policy.ts";
import type { Services } from "#/lib/services.ts";

type Answer<Data> = [Data] extends [never] ? Response : Data | ApiResponse<Data>;

type Params<Path extends string, IdName extends string> = {
  [Name in ParamNames<Path>]: Name extends IdName ? number : string;
};

type Context<Path extends string, IdName extends string, T extends EndpointTypes> = {
  request: Request;
  params: Params<Path, IdName>;
  /** Checks the session again, which can end while the sender holds back the rest of the body. */
  readBody: (maxBytes?: number) => ReturnType<typeof parseBody<T["body"]>>;
  readQuery: () => ReturnType<typeof parseQuery<T["query"]>>;
};

type Handlers<
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  IdName extends string,
> = {
  [M in keyof Types]: (
    context: Context<Path, IdName, Types[M]> & Callers[AccessOf<M & string, Path>],
  ) => Effect.Effect<Answer<Types[M]["data"]>, TaggedAppError, Services>;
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

const readParams = Effect.fnUntraced(function* (
  params: Record<string, string>,
  ids: Readonly<Record<string, string>> = {},
) {
  const values: Record<string, string | number> = { ...params };
  for (const [name, label] of Object.entries(ids)) {
    values[name] = yield* requirePositiveIntParam(params[name] ?? "", label);
  }
  return values;
});

function hasParamsOf<Path extends string, IdName extends string>(
  { path, ids = {} }: { path: Path; ids: Readonly<Record<string, string>> | undefined },
  params: Record<string, string | number>,
): params is Params<Path, IdName> {
  return path
    .split("/")
    .filter((segment) => isParam(segment))
    .map((segment) => segment.slice(1))
    .every((name) => typeof params[name] === (Object.hasOwn(ids, name) ? "number" : "string"));
}

function hasMethod<Endpoints extends object>(
  endpoints: Endpoints,
  method: Method,
): method is Method & keyof Endpoints {
  return Object.hasOwn(endpoints, method);
}

/**
 * A handler gives the data of its answer. Who may call it is in `auth-policy.ts`, and is checked before
 * the handler begins.
 */
export function defineRoute<
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  IdName extends string = never,
>(
  contract: ApiContract<Path, Types, IdName>,
  handlers: Handlers<Path, Types, IdName>,
  /** The methods that finish their work when the server stops. */
  { uninterruptible = [] }: { uninterruptible?: Method[] } = {},
): ApiRoute {
  const { path, endpoints } = contract;

  return {
    path,
    methods: METHODS.filter((method) => hasMethod(endpoints, method)),
    handle: async (method, { request, params: rawParams }) => {
      if (!hasMethod(endpoints, method)) {
        throw new Error(`${path} has no ${method}.`);
      }
      const { data, body, query, topics } = endpoints[method];
      // Before the handler reads, because a change during that can be missing from the answer.
      const change = typeof topics === "function" ? getLastChange() : undefined;
      return runForCaller(
        request,
        getAccess(method, path),
        Effect.fnUntraced(function* (caller) {
          const params = yield* readParams(rawParams, contract.ids);
          if (!hasParamsOf<Path, IdName>(contract, params)) {
            return yield* Effect.die(new Error(`${path} got other params than it names.`));
          }
          const answer = yield* handlers[method]({
            ...caller,
            request,
            params,
            readBody: (maxBytes) => parseBody(request, body, maxBytes),
            readQuery: () => parseQuery(query, new URL(request.url).searchParams),
          });
          // The number of the last change counts those that a guest may not see.
          const isGuest = "reach" in caller && caller.reach !== "everything";
          return writeAnswer(answer, data, isGuest ? undefined : change);
        }),
        { uninterruptible: uninterruptible.includes(method) },
      );
    },
  };
}

function decodeSegments(pathname: string): string[] | null {
  try {
    // A part can have a slash of its own once decoded.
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
  return matches.at(0) ?? null;
}
