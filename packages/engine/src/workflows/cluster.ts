import * as LibsqlClient from "@effect/sql-libsql/LibsqlClient";
import * as ClusterWorkflowEngine from "effect/cluster/ClusterWorkflowEngine";
import * as EntityAddress from "effect/cluster/EntityAddress";
import * as EntityId from "effect/cluster/EntityId";
import * as EntityType from "effect/cluster/EntityType";
import * as MessageStorage from "effect/cluster/MessageStorage";
import * as RunnerHealth from "effect/cluster/RunnerHealth";
import * as Runners from "effect/cluster/Runners";
import * as RunnerStorage from "effect/cluster/RunnerStorage";
import * as Sharding from "effect/cluster/Sharding";
import * as ShardingConfig from "effect/cluster/ShardingConfig";
import * as SqlMessageStorage from "effect/cluster/SqlMessageStorage";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { openLibraryDatabase } from "@clanki/db/startup";

const SHARD_GROUP = "default";

/** All of it, because `SingleRunner.layer` reads what is missing from the environment, such as `PORT`. */
const config = ShardingConfig.layer({
  // Stored with every run, which another number would leave behind.
  shardsPerGroup: 300,
  entityMessagePollInterval: "1 second",
  // By then `stop()` has given the work its time.
  entityTerminationTimeout: 0,
  // Looks for other processes, and there are none.
  refreshAssignmentsInterval: "1 day",
});

const databaseLayer = (file: string) =>
  Layer.unwrap(
    Effect.acquireRelease(
      Effect.promise(() => openLibraryDatabase(file)),
      (client) => Effect.sync(() => client.close()),
    ).pipe(Effect.map((liveClient) => LibsqlClient.layer({ liveClient }))),
  );

/** One process without locks on its runs, because the server has locked the whole data folder. */
export const clusterLayer = (file: string) =>
  ClusterWorkflowEngine.layer.pipe(
    Layer.provideMerge(Sharding.layer),
    Layer.provide(Runners.layerNoop),
    Layer.provideMerge(SqlMessageStorage.layer),
    Layer.provide([RunnerStorage.layerMemory, RunnerHealth.layerNoop, config]),
    Layer.provideMerge(databaseLayer(file)),
    Layer.provide(Digest.layerWebCrypto),
  );

/** Effect itself deletes only by age, and that includes runs that wait. */
export const deleteStoredRun = Effect.fnUntraced(function* (workflow: string, run: string) {
  const storage = yield* MessageStorage.MessageStorage;
  const sharding = yield* Sharding.Sharding;
  const entityId = EntityId.make(run);
  const shardId = sharding.getShardId(entityId, SHARD_GROUP);
  // The names that Effect gives to what it stores of a run.
  for (const type of [`Workflow/${workflow}`, "Workflow/-/DurableClock"]) {
    yield* Effect.orDie(
      storage.clearAddress(
        EntityAddress.make({ entityType: EntityType.make(type), entityId, shardId }),
      ),
    );
  }
});
