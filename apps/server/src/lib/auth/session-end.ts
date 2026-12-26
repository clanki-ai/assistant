/** On `globalThis` for the reloads of the development server. */
const holder = globalThis as typeof globalThis & {
  clankiSessionEnds?: Map<string, Set<() => void>>;
};
holder.clankiSessionEnds ??= new Map();
const listeners = holder.clankiSessionEnds;

/**
 * Calls `listener` when the session ends, for an answer that takes longer than the check at its start.
 * Returns how to stop that.
 */
export function onSessionEnd(id: string, listener: () => void): () => void {
  const ofSession = listeners.get(id) ?? new Set();
  listeners.set(id, ofSession.add(listener));
  return () => {
    ofSession.delete(listener);
    if (ofSession.size === 0 && listeners.get(id) === ofSession) {
      listeners.delete(id);
    }
  };
}

export function announceEnd(id: string): void {
  const ended = id === "all" ? [...listeners.values()] : [listeners.get(id) ?? []];
  for (const listener of ended.flatMap((ofSession) => [...ofSession])) {
    listener();
  }
}
