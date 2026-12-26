import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { repeat } from "./repeat.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("starts again at once, and ignores what was running", async () => {
  const signals: AbortSignal[] = [];
  const answers: Array<(delay: number | null) => void> = [];
  const loop = repeat((signal) => {
    signals.push(signal);
    return new Promise((resolve) => {
      answers.push(resolve);
    });
  });

  loop.restart();
  expect(signals.map(({ aborted }) => aborted)).toStrictEqual([true, false]);

  answers[0]?.(10);
  await vi.advanceTimersByTimeAsync(1000);
  expect(signals).toHaveLength(2);

  answers[1]?.(10);
  await vi.advanceTimersByTimeAsync(10);
  expect(signals).toHaveLength(3);

  loop.stop();
  answers[2]?.(10);
  await vi.advanceTimersByTimeAsync(1000);
  expect(signals).toHaveLength(3);
});
