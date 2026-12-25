/** Prints to the terminal that started the app. The only file that may. */
export const log = {
  info: (...values: unknown[]) => {
    console.info(...values);
  },
  warn: (...values: unknown[]) => {
    console.warn(...values);
  },
  error: (...values: unknown[]) => {
    console.error(...values);
  },
};
