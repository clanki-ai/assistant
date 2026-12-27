import type { UsageLimit } from "@clanki/contracts/providers/limits";
import type { ChatMessage } from "@clanki/contracts/chats/types";

const MINUTE = 60_000;

const toPercent = (part: number) => Math.round(Math.min(1, Math.max(0, part)) * 100);

function formatTimeLeft(ms: number): string {
  const minutes = Math.ceil(ms / MINUTE);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) {
    return `${days}d ${hours % 24}h`;
  }
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export function describeLimit({ usedPercent, startedAt, resetsAt }: UsageLimit, now: number) {
  const left = 100 - Math.round(usedPercent);
  const timeLeft = resetsAt && resetsAt.getTime() - now;
  const reset =
    timeLeft === undefined
      ? null
      : timeLeft > 0
        ? `resets in ${formatTimeLeft(timeLeft)}`
        : "resets now";
  return {
    left,
    /** What would be left if the user spent the same all the time. */
    evenLeft:
      startedAt && resetsAt && resetsAt > startedAt
        ? toPercent((resetsAt.getTime() - now) / (resetsAt.getTime() - startedAt.getTime()))
        : null,
    text: [`${left}% left`, reset].filter(Boolean).join(" · "),
  };
}

export const EVEN_PACE_HINT = "The line is where you would be if you spent the same all the time.";

export const describeAnswerError = (
  { message, resetsAt }: NonNullable<ChatMessage["error"]>,
  formatTime: (time: Date) => string,
) => (resetsAt ? `${message} The limit resets on ${formatTime(resetsAt)}.` : message);
