import { expect, it, vi } from "vite-plus/test";

import { checkStatus } from "./status.ts";

it("answers in time when the vendor's program hangs", async () => {
  const status = checkStatus({
    displayName: "Claude",
    check: () => new Promise(() => {}),
    limitMs: 20,
  });

  await expect(status).resolves.toStrictEqual({
    state: "unknown",
    message: "Could not check Claude: it did not answer on the server in time.",
  });
});

it("reports an unexpected error to the app, and only says to the user that there was one", async () => {
  const error = new Error("EACCES: /home/ada/.claude");
  const onError = vi.fn<(error: unknown) => void>();

  const status = await checkStatus({
    displayName: "Claude",
    check: () => Promise.reject(error),
    onError,
  });

  expect(status).toStrictEqual({
    state: "unknown",
    message: "Could not check Claude: something went wrong on the server.",
  });
  expect(onError).toHaveBeenCalledExactlyOnceWith(error);
});
