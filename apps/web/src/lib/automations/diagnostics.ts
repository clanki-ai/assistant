function getErrorProperty(error: Error, key: string): unknown {
  return Object.hasOwn(error, key) ? Reflect.get(error, key) : undefined;
}

function stringifyDetail(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return JSON.stringify(value);
}

const DETAIL_PROPERTIES = [
  { label: "code", key: "code" },
  { label: "type", key: "type" },
  { label: "requestId", key: "requestID" },
];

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

  for (const { label, key } of DETAIL_PROPERTIES) {
    const value = getErrorProperty(error, key);
    if (value !== undefined && value !== null) {
      details.push(`${label} ${stringifyDetail(value)}`);
    }
  }

  const suffix = details.length > 0 ? ` [${details.join(", ")}]` : "";
  const base = `${error.message}${suffix}`;
  const cause = getErrorProperty(error, "cause");

  return cause === undefined ? base : `${base}; caused by ${formatUpstreamError(cause)}`;
}
