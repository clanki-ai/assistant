import * as Schema from "effect/Schema";

import type { Topic } from "../topics.ts";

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

/** What an answer depends on, or `"none"` when no topic can tell that it changed. */
type AnswerTopics<ParamName extends string> =
  | ((getParam: (name: ParamName) => string) => readonly Topic[])
  | "none";

type Endpoint<T extends EndpointTypes, Topics> = {
  data: Schema.Codec<T["data"], T["dataOutput"]>;
  body: Schema.Codec<T["body"], T["bodyInput"]>;
  query: Schema.Codec<T["query"], T["queryInput"]>;
  /** A query that asks for it loads again when one of these changes. */
  topics: Topics;
};

export type ApiContract<
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  IdName extends string = never,
> = {
  path: Path;
  /** The params that are the number of a row, with how to call them when they are not. */
  ids: Readonly<Record<IdName, string>> | undefined;
  endpoints: {
    [M in keyof Types]: Endpoint<
      Types[M],
      M extends "GET" ? AnswerTopics<ParamNames<Path>> : undefined
    >;
  };
};

export type ParamNames<Path extends string> = Path extends `${infer Start}/${infer Rest}`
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
>(options: {
  data: Schema.Codec<Data, DataOutput>;
  body?: Schema.Codec<Body, BodyInput>;
  query?: Schema.Codec<Query, QueryInput>;
}): Endpoint<
  {
    data: Data;
    dataOutput: DataOutput;
    body: Body;
    bodyInput: BodyInput;
    query: Query;
    queryInput: QueryInput;
  },
  undefined
> {
  return { body: Schema.Never, query: Schema.Never, topics: undefined, ...options };
}

/** For `GET`, which has to say what its answer depends on. */
export function readEndpoint<
  Data,
  DataOutput,
  Query = never,
  QueryInput extends QueryValues = never,
  ParamName extends string = never,
>(options: {
  data: Schema.Codec<Data, DataOutput>;
  query?: Schema.Codec<Query, QueryInput>;
  topics: AnswerTopics<ParamName>;
}): Endpoint<
  {
    data: Data;
    dataOutput: DataOutput;
    body: never;
    bodyInput: never;
    query: Query;
    queryInput: QueryInput;
  },
  AnswerTopics<ParamName>
> {
  return { body: Schema.Never, query: Schema.Never, ...options };
}

export function defineApi<
  Path extends `/api/${string}`,
  Types extends { [Name in keyof Types]: Name extends Method ? EndpointTypes : never },
  IdName extends ParamNames<Path> = never,
>(
  path: Path,
  endpoints: ApiContract<Path, Types>["endpoints"],
  ids?: Readonly<Record<IdName, string>>,
): ApiContract<Path, Types, IdName> {
  return { path, endpoints, ids };
}

function readParams(path: string, params: Record<string, string>) {
  const values = new Map(Object.entries(params));
  return (name: string) => {
    const value = values.get(name);
    if (!value) {
      throw new Error(`The address ${path} needs a value for $${name}.`);
    }
    return value;
  };
}

export function buildPath<Path extends string>(path: Path, params: PathParams<Path>): string {
  const getParam = readParams(path, params);
  return path
    .split("/")
    .map((segment) =>
      segment.startsWith("$") ? encodeURIComponent(getParam(segment.slice(1))) : segment,
    )
    .join("/");
}

type AnyInput = {
  params?: Record<string, string> | undefined;
  query?: QueryValues | undefined;
  body?: unknown;
  keepalive?: boolean;
};

/** Unlike in a body, `undefined` is left out of an address. */
type QueryArgument<T> = {
  [K in keyof T]: Partial<Pick<T, K>> extends Pick<T, K> ? T[K] | undefined : T[K];
};

type Input<Path extends string, T extends EndpointTypes> = Pick<AnyInput, "keepalive"> &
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
>(
  { path, endpoints }: ApiContract<Path, Types>,
  method: M,
  ...[input]: InputArgument<Path, Types[M]>
) {
  const { params = {}, query = {}, body, ...init }: AnyInput = input ?? {};
  const search = new URLSearchParams(
    Object.entries(query).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])),
  ).toString();
  const { topics } = endpoints[method];
  return {
    path: `${buildPath<string>(path, params)}${search && `?${search}`}`,
    init: {
      ...init,
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
    },
    topics: typeof topics === "function" ? topics(readParams(path, params)) : [],
  };
}
