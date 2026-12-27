import * as Schema from "effect/Schema";

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type Method = (typeof METHODS)[number];

type QueryValues = Record<string, string | undefined>;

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

export type ApiContract<Path extends string, Types extends Record<keyof Types, EndpointTypes>> = {
  path: Path;
  endpoints: { [M in keyof Types]: Endpoint<Types[M]> };
};

type ParamNames<Path extends string> = Path extends `${infer Start}/${infer Rest}`
  ? ParamNames<Start> | ParamNames<Rest>
  : Path extends `$${infer Name}`
    ? Name
    : never;
export type PathParams<Path extends string> = Record<ParamNames<Path>, string>;

export const noContent = Schema.Undefined;
export const notJson = Schema.Never;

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

/** Unlike in a body, `undefined` is left out of an address. */
type QueryArgument<T> = {
  [K in keyof T]: Partial<Pick<T, K>> extends Pick<T, K> ? T[K] | undefined : T[K];
};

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

export type InputArgument<Path extends string, T extends EndpointTypes> =
  Partial<Input<Path, T>> extends Input<Path, T> ? [input?: Input<Path, T>] : [Input<Path, T>];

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
