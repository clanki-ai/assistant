type ErrorDiagnostic = {
  message: string;
  constructorName?: string;
  status?: number;
  code?: unknown;
  type?: unknown;
  requestId?: unknown;
  cause?: ErrorDiagnostic;
};

function getErrorProperty(error: Error, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(error, key) ? Reflect.get(error, key) : undefined;
}

function summarizeError(error: unknown): ErrorDiagnostic {
  if (!(error instanceof Error)) {
    return { message: String(error) };
  }

  const diagnostic: ErrorDiagnostic = { message: error.message };

  const constructorName = error.constructor.name;
  if (constructorName && constructorName !== error.name) {
    diagnostic.constructorName = constructorName;
  }

  const status = getErrorProperty(error, "status");
  if (typeof status === "number") {
    diagnostic.status = status;
  }

  const code = getErrorProperty(error, "code");
  if (code !== undefined) {
    diagnostic.code = code;
  }

  const type = getErrorProperty(error, "type");
  if (type !== undefined) {
    diagnostic.type = type;
  }

  const requestId = getErrorProperty(error, "requestID");
  if (requestId !== undefined) {
    diagnostic.requestId = requestId;
  }

  const cause = getErrorProperty(error, "cause");
  if (cause !== undefined) {
    diagnostic.cause = summarizeError(cause);
  }

  return diagnostic;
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

function renderErrorDiagnostic(summary: ErrorDiagnostic): string {
  const details: string[] = [];

  if (summary.constructorName) {
    details.push(summary.constructorName);
  }
  if (summary.status !== undefined) {
    details.push(`status ${summary.status}`);
  }
  if (summary.code !== undefined && summary.code !== null) {
    details.push(`code ${stringifyDetail(summary.code)}`);
  }
  if (summary.type !== undefined && summary.type !== null) {
    details.push(`type ${stringifyDetail(summary.type)}`);
  }
  if (summary.requestId !== undefined && summary.requestId !== null) {
    details.push(`requestId ${stringifyDetail(summary.requestId)}`);
  }

  const suffix = details.length > 0 ? ` [${details.join(", ")}]` : "";
  const base = `${summary.message}${suffix}`;

  return summary.cause ? `${base}; caused by ${renderErrorDiagnostic(summary.cause)}` : base;
}

/**
 * Render an error into a single, information-rich line. Used to enrich thrown
 * error messages, because Cloudflare Workflows serialize errors across the
 * `step.do` boundary and drop non-standard properties (status, code, cause),
 * leaving only `message`. Folding the detail into the message keeps it visible
 * in the run record, invocation logs, and Sentry.
 */
export function formatUpstreamError(error: unknown): string {
  return renderErrorDiagnostic(summarizeError(error));
}
