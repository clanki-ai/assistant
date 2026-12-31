/**
 * In milliseconds, one after the other. The launcher kills the server after 15 seconds
 * (`STOP_TIMEOUT_MS` of `@clanki/server-process`), and that leaves AI programs running.
 */
export const STOP_LIMITS = {
  requests: 2_000,
  jobs: 5_000,
  /** Ending an AI program takes up to 4 s. A job that needs longer runs again after its lease. */
  jobEnd: 5_000,
  sentry: 2_000,
  /** The server exits then, whatever still runs, such as a chat or a tool that does not end. */
  everything: 14_000,
};
