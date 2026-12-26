import * as Effect from "effect/Effect";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { AppError } from "@clanki/contracts/errors";

import { runEffect, startServices, stopServices } from "./services.ts";

afterEach(() => stopServices());

it("rejects with the error itself, expected or not", async () => {
  const expected = new AppError("This does not exist", "not_found", 404);
  const unexpected = new Error("disk full");

  await expect(runEffect(Effect.fail(expected))).rejects.toBe(expected);
  await expect(runEffect(Effect.die(unexpected))).rejects.toBe(unexpected);
});

it.each([
  [
    "its caller leaves",
    (caller: AbortController) => {
      caller.abort();
      return Promise.resolve();
    },
  ],
  ["the services stop", () => stopServices()],
])("cleans up and says that it was interrupted when %s", async (_name, interrupt) => {
  const cleanUp = vi.fn<() => void>();
  const caller = new AbortController();
  const work = Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(cleanUp)));
  const error = runEffect(work, { signal: caller.signal }).catch((error_: unknown) => error_);

  await interrupt(caller);

  expect(await error).toMatchObject({ code: "interrupted", status: 503 });
  expect(cleanUp).toHaveBeenCalledOnce();
});

it("lets the code that a reload replaced neither finish nor start its services again", async () => {
  await startServices();
  vi.resetModules();
  const next = await import("./services.ts");
  await next.startServices();

  await expect(runEffect(Effect.void)).rejects.toMatchObject({ code: "interrupted" });
  await expect(next.runEffect(Effect.succeed("new"))).resolves.toBe("new");
  await next.stopServices();
});

it("stops the services of the previous version when a reload did not replace them yet", async () => {
  vi.resetModules();
  const previous = await import("./services.ts");
  await previous.startServices();
  const cleanUp = vi.fn<() => void>();
  const work = Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(cleanUp)));
  const error = previous.runEffect(work).catch((error_: unknown) => error_);
  vi.resetModules();
  const next = await import("./services.ts");

  await next.stopServices();

  expect(await error).toMatchObject({ code: "interrupted" });
  expect(cleanUp).toHaveBeenCalledOnce();
});
