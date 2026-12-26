/**
 * How long each part of a shutdown may take, in milliseconds. The desktop app kills the server
 * after 15 seconds (`STOP_TIMEOUT_MS` in its `server.ts`), and that leaves AI programs running.
 *
 * | Part, one after another                               | At most |
 * | ----------------------------------------------------- | ------- |
 * | Open requests finish                                  |     2 s |
 * | Running jobs finish. Chats and sign-ins stop          |     5 s |
 * | Jobs that did not finish are interrupted, and end     |     5 s |
 * | Sentry sends its last reports                         |     2 s |
 * | Everything                                            |    14 s |
 */
export const STOP_LIMITS = {
  requests: 2_000,
  jobs: 5_000,
  /**
   * An AI program that is asked to stop takes just over 2 seconds, and its adapter up to 4. A job
   * that needs longer is not handed back: it runs again when its lease of 15 seconds ends. Also how
   * long a reload of the development server waits.
   */
  jobEnd: 5_000,
  sentry: 2_000,
  /** The server exits then, whatever still runs, such as a chat or a tool that does not end. */
  everything: 14_000,
};
