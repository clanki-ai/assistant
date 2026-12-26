function getErrorProperty(error: Error, key: string): unknown {
  return Object.hasOwn(error, key) ? Reflect.get(error, key) : undefined;
}

/**
 * Render an error into a single, information-rich line. Used to enrich thrown
 * error messages, because only the message of a failed step is stored. Folding the
 * detail (status, code, cause) into it keeps it visible in the run record, logs,
 * and Sentry.
 */
export function formatUpstreamError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const details: string[] = [];
  const constructorName = error.constructor.name;
  if (constructorName && constructorName !== error.name) {
    details.push(constructorName);
  }
  const status = getErrorProperty(error, "status");
  if (typeof status === "number") {
    details.push(`status ${status}`);
  }
  for (const [label, key] of [
    ["code", "code"],
    ["type", "type"],
    ["requestId", "requestID"],
  ] as const) {
    const value = getErrorProperty(error, key);
    if (value !== undefined && value !== null) {
      details.push(`${label} ${typeof value === "string" ? value : JSON.stringify(value)}`);
    }
  }

  const suffix = details.length > 0 ? ` [${details.join(", ")}]` : "";
  const cause = getErrorProperty(error, "cause");
  const causedBy = cause === undefined ? "" : `; caused by ${formatUpstreamError(cause)}`;
  return `${error.message}${suffix}${causedBy}`;
}
