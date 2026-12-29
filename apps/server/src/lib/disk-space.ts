import { statfs } from "node:fs/promises";

import * as Effect from "effect/Effect";

import type { DiskSpace } from "@clanki/contracts/api/disk-space";

import { getConfig } from "#/config/index.ts";

export const readDiskSpace = Effect.promise(async (): Promise<DiskSpace> => {
  const { bavail, blocks, bsize } = await statfs(getConfig().dataDir);
  // `bfree` also counts what only the system may use.
  return { free: bavail * bsize, total: blocks * bsize };
});
