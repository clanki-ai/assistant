import * as Schema from "effect/Schema";

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type Method = (typeof METHODS)[number];

/** An address holds only text, such as `"5"` for a schema that makes a number of it. */
type QueryValues = Record<string, string | undefined>;

/**
 * What an endpoint takes and answers. An `Input` is what a client sends, before it is parsed. An
 * `Output` is what the server sends, before the client parses it.
 */
export type EndpointTypes = {
  data: unknown;
  dataOutput: unknown;
  body: unknown;
  bodyInput: unknown;
  query: unknown;
  queryInput: QueryValues;
};

export type Endpoint<T extends EndpointTypes> = {
  data: Schema.Codec<T["data"], T["dataOutput"]>;
  body: Schema.Codec<T["body"], T["bodyInput"]>;
  query: Schema.Codec<T["query"], T["queryInput"]>;
};

/** An address of the API, such as `/api/chats/$chatId`, and the endpoint of each method there. */
export type ApiContract<Path extends string, Types extends Record<keyof Types, EndpointTypes>> = {
  path: Path;
  endpoints: { [M in keyof Types]: Endpoint<Types[M]> };
};

/** The names behind a `$` in a path: `"id"` for `/api/chats/$id/stop`. */
type ParamNames<Path extends string> = Path extends `${infer Start}/${infer Rest}`
  ? ParamNames<Start> | ParamNames<Rest>
  : Path extends `$${infer Name}`
    ? Name
    : never;
export type PathParams<Path extends string> = Record<ParamNames<Path>, string>;

/** An empty answer, with status 204. */
export const noContent = Schema.Undefined;
/** An answer that is not JSON, such as an image. The browser opens its address itself. */
export const notJson = Schema.Never;

/** `data` is what a success answers. Without a body or query, the endpoint takes none. */
export function endpoint<
  Data,
  DataOutput,
  Body = never,
  BodyInput = never,
  Query = never,
  QueryInput extends QueryValues = never,
>(schemas: {
  data: Schema.Codec<Data, DataOutput>;
  body?: Schema.Codec<Body, BodyInput>;
  query?: Schema.Codec<Query, QueryInput>;
}): Endpoint<{
  data: Data;
  dataOutput: DataOutput;
  body: Body;
  bodyInput: BodyInput;
  query: Query;
  queryInput: QueryInput;
}> {
  return { body: Schema.Never, query: Schema.Never, ...schemas };
}

export function defineApi<
  Path extends `/api/${string}`,
  Types extends { [Name in keyof Types]: Name extends Method ? EndpointTypes : never },
>(path: Path, endpoints: ApiContract<Path, Types>["endpoints"]): ApiContract<Path, Types> {
  return { path, endpoints };
}

/** The address with its parameters filled in. */
export function buildPath<Path extends string>(path: Path, params: PathParams<Path>): string {
  const values = new Map<string, string>(Object.entries(params));
  return path
    .split("/")
    .map((segment) => {
      if (!segment.startsWith("$")) {
        return segment;
      }
      const value = values.get(segment.slice(1));
      if (!value) {
        throw new Error(`The address ${path} needs a value for ${segment}.`);
      }
      return encodeURIComponent(value);
    })
    .join("/");
}

type AnyInput = {
  params?: Record<string, string> | undefined;
  query?: QueryValues | undefined;
  body?: unknown;
  signal?: AbortSignal;
  keepalive?: boolean;
};

/** What is `undefined` does not go into the address, unlike in a body. */
type QueryArgument<T> = {
  [K in keyof T]: Partial<Pick<T, K>> extends Pick<T, K> ? T[K] | undefined : T[K];
};

/** Asks for what the endpoint takes, and refuses the rest. */
type Input<Path extends string, T extends EndpointTypes> = Pick<AnyInput, "signal" | "keepalive"> &
  ([keyof PathParams<Path>] extends [never]
    ? { params?: undefined }
    : { params: PathParams<Path> }) &
  ([T["bodyInput"]] extends [never] ? { body?: undefined } : { body: T["bodyInput"] }) &
  ([T["queryInput"]] extends [never]
    ? { query?: undefined }
    : Partial<T["queryInput"]> extends T["queryInput"]
      ? { query?: QueryArgument<T["queryInput"]> }
      : { query: QueryArgument<T["queryInput"]> });

/** Only an endpoint that needs something has an argument that must be given. */
export type InputArgument<Path extends string, T extends EndpointTypes> =
  Partial<Input<Path, T>> extends Input<Path, T> ? [input?: Input<Path, T>] : [Input<Path, T>];

/** The path and the options for `fetch`, for every client of the API. */
export function buildRequest<
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  M extends keyof Types & Method,
>(contract: ApiContract<Path, Types>, method: M, ...[input]: InputArgument<Path, Types[M]>) {
  const { params = {}, query = {}, body, ...init }: AnyInput = input ?? {};
  const search = new URLSearchParams(
    Object.entries(query).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])),
  ).toString();
  return {
    path: `${buildPath<string>(contract.path, params)}${search && `?${search}`}`,
    init: {
      ...init,
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
    },
  };
}
