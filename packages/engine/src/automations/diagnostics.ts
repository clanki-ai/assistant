function getErrorProperty(error: Error, key: string): unknown {
  return Object.hasOwn(error, key) ? Reflect.get(error, key) : undefined;
}

// Only the message of a failed step is stored, so it has to hold the details and the causes.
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
  const code = getErrorProperty(error, "code");
  if (typeof code === "string" || typeof code === "number") {
    details.push(`code ${code}`);
  }

  const suffix = details.length > 0 ? ` [${details.join(", ")}]` : "";
  const cause = getErrorProperty(error, "cause");
  const causedBy = cause === undefined ? "" : `; caused by ${formatUpstreamError(cause)}`;
  return `${error.message}${suffix}${causedBy}`;
}
