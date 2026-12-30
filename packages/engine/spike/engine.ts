/* oxlint-disable effecttsgo/unstable-api-usage, typescript/no-unsafe-type-assertion, unicorn/no-useless-spread, unicorn/prefer-string-replace-all -- throwaway experiment, never merged */
/** Throwaway: the engine on a database file of its own, with every statement counted. */
import { pathToFileURL } from "node:url";

import * as LibsqlClient from "@effect/sql-libsql/LibsqlClient";
import * as ClusterWorkflowEngine from "effect/cluster/ClusterWorkflowEngine";
import type { ShardingConfig } from "effect/cluster/ShardingConfig";
import * as SingleRunner from "effect/cluster/SingleRunner";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

export const statements = {
  reads: 0,
  writes: 0,
  transactions: 0,
  bySql: new Map<string, number>(),
};

type Sdk = {
  execute: (statement: { sql: string }) => Promise<unknown>;
  transaction: (mode: string) => Promise<Sdk>;
};

function countOn(sdk: Sdk): Sdk {
  const execute = sdk.execute.bind(sdk);
  sdk.execute = (statement) => {
    const sql = statement.sql.replace(/\s+/g, " ").trim();
    statements[/^(select|pragma)/i.test(sql) ? "reads" : "writes"] += 1;
    // Without the list of 300 shards.
    const key = sql.replace(/\([^()]{60,}\)/g, "(…)").slice(0, 110);
    statements.bySql.set(key, (statements.bySql.get(key) ?? 0) + 1);
    return execute(statement);
  };
  return sdk;
}

const sqlLayer = (file: string, busyTimeout: number) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { sdk } = (yield* LibsqlClient.LibsqlClient) as unknown as { sdk: Sdk };
      countOn(sdk);
      const transaction = sdk.transaction.bind(sdk);
      sdk.transaction = async (mode) => {
        statements.transactions += 1;
        return countOn(await transaction(mode));
      };
      yield* sql`PRAGMA journal_mode = WAL`;
      yield* sql`PRAGMA secure_delete = ON`;
    }).pipe(Effect.orDie),
  ).pipe(
    Layer.provideMerge(
      // Not in the types, but it is passed on.
      LibsqlClient.layer({ url: pathToFileURL(file).href, ...{ timeout: busyTimeout } }),
    ),
  );

export type EngineSettings = {
  busyTimeout?: number | undefined;
  runnerStorage?: "memory" | "sql";
  sharding?: Partial<ShardingConfig["Service"]>;
};

/** What one process that already holds the lock on its data folder needs. */
export const CHOSEN: EngineSettings = {
  // No other process can have a shard, so nothing has to be locked, refreshed or expire.
  runnerStorage: "memory",
  sharding: { entityMessagePollInterval: "1 second", entityTerminationTimeout: "4 seconds" },
};

export const engineLayer = (file: string, settings: EngineSettings = {}) =>
  ClusterWorkflowEngine.layer.pipe(
    Layer.provideMerge(
      SingleRunner.layer({
        runnerStorage: settings.runnerStorage,
        shardingConfig: settings.sharding,
      }),
    ),
    Layer.provideMerge(sqlLayer(file, settings.busyTimeout ?? 5000)),
    Layer.provide(Digest.layerWebCrypto),
  );
