const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const dayOfOtherYear = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** For inside a sentence: "today", or "5 Dec". */
export function formatDay(date: Date, now = new Date()) {
  const inDays = (days: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toDateString();
  switch (date.toDateString()) {
    case inDays(-1):
      return "yesterday";
    case inDays(0):
      return "today";
    case inDays(1):
      return "tomorrow";
    default:
      return (date.getFullYear() === now.getFullYear() ? day : dayOfOtherYear).format(date);
  }
}

/** For inside a sentence: "today at 08:30", or "5 Dec at 08:30". */
export const formatTime = (date: Date, now = new Date()) =>
  `${formatDay(date, now)} at ${clock.format(date)}`;

/** For a time by itself. */
export function formatTimeAlone(date: Date, now?: Date) {
  const text = formatTime(date, now);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
