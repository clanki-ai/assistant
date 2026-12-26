/** In this order, because Android also says Linux. An iPad says that it is a Mac. */
const DEVICES = [
  ["iPhone", /iPhone/],
  ["iPad", /iPad/],
  ["Android device", /Android/],
  ["Mac", /Macintosh/],
  ["Windows computer", /Windows/],
  ["Linux computer", /Linux/],
] as const;

/** Never the text itself, because whoever opens a session chooses it. */
export function describeDevice(userAgent: string | null): string | null {
  return DEVICES.find(([, pattern]) => pattern.test(userAgent ?? ""))?.[0] ?? null;
}
