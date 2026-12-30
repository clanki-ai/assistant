import cronstrue from "cronstrue";

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** Continues a sentence, such as "every Monday at 08:00". Null for a schedule that says more. */
export function describeSimpleCron(cron: string): string | null {
  const [, minute = "", hour = "", day = ""] =
    /^([0-5]?\d) ([01]?\d|2[0-3]) \* \* (\*|[0-7]|1-5)$/.exec(cron) ?? [];
  if (minute === "") {
    const words = describeCron(cron);
    return words !== null && /^Every (minute|hour|\d+ (minutes|hours))$/.test(words)
      ? words.toLowerCase()
      : null;
  }
  const days = day === "*" ? "day" : day === "1-5" ? "weekday" : DAYS[Number(day)];
  return `every ${days} at ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
}

/** Null for a broken expression: an approval shows what the AI wrote before the server checks it. */
export function describeCron(cron: string): string | null {
  try {
    return cronstrue.toString(cron, { use24HourTimeFormat: true });
  } catch {
    return null;
  }
}
