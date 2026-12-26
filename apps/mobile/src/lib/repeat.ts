export type Loop = {
  /** Gives up what runs now, or the wait for the next time, and starts at once. */
  restart: () => void;
  stop: () => void;
};

/**
 * Runs `work` again and again. It gives how long to wait for the next time, or null to wait for
 * `restart()`. After a restart or stop, its signal is aborted and what it gives is ignored.
 */
export function repeat(work: (signal: AbortSignal) => Promise<number | null>): Loop {
  let gone = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    const { signal } = gone;
    const delay = await work(signal);
    if (delay !== null && !signal.aborted) {
      timeout = setTimeout(() => void run(), delay);
    }
  };
  const stop = () => {
    gone.abort();
    clearTimeout(timeout);
  };
  const restart = () => {
    stop();
    gone = new AbortController();
    void run();
  };
  restart();
  return { restart, stop };
}
