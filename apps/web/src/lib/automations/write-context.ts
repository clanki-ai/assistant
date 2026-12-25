import { AsyncLocalStorage } from "node:async_hooks";

import { getSessionFromRequest } from "#/lib/auth-session.ts";
import type { UpsertExternalKey } from "#/lib/ontology/rows.ts";

import type { OntologyEventSource } from "./types.ts";

export type SessionRowWriteSourceType = Extract<
  OntologyEventSource,
  { type: "api" | "chat"; userId: string }
>["type"];

export type RowWriteContext = {
  source: OntologyEventSource;
  external?: UpsertExternalKey;
};

const rowWriteContextStorage = new AsyncLocalStorage<RowWriteContext>();

export function getRowWriteContext(): RowWriteContext | undefined {
  return rowWriteContextStorage.getStore();
}

export async function withRowWriteContextAsync<T>(
  context: RowWriteContext,
  fn: () => Promise<T>,
): Promise<T> {
  return rowWriteContextStorage.run(context, fn);
}

export async function withOptionalSessionRowWriteContext<T>(
  request: Request,
  sourceType: SessionRowWriteSourceType,
  fn: () => Promise<T>,
): Promise<T> {
  const session = await getSessionFromRequest(request);
  if (!session?.user.id) {
    return fn();
  }

  return withRowWriteContextAsync({ source: { type: sourceType, userId: session.user.id } }, fn);
}

export function mergeRowWriteContext(patch: Partial<RowWriteContext>): RowWriteContext {
  const current = getRowWriteContext();
  if (!current) {
    if (!patch.source) {
      return { source: { type: "system" }, ...patch };
    }
    return { source: patch.source, external: patch.external };
  }

  return {
    source: patch.source ?? current.source,
    external: patch.external ?? current.external,
  };
}
