import type { AutomationStep, OntologyEvent } from "./types.ts";

type ErrorDiagnostic = {
  name: string;
  message: string;
  constructorName?: string;
  status?: number;
  code?: unknown;
  type?: unknown;
  param?: unknown;
  requestId?: unknown;
  responseBody?: unknown;
  cause?: ErrorDiagnostic;
};

const MAX_RESPONSE_BODY_LENGTH = 1_000;

type OutputSchemaDiagnostic = {
  propertyCount: number;
  properties: Record<string, string>;
  required: string[];
  unsupportedProperties: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorProperty(error: Error, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(error, key) ? Reflect.get(error, key) : undefined;
}

function summarizeResponseBody(body: unknown): unknown {
  if (typeof body === "string" && body.length > MAX_RESPONSE_BODY_LENGTH) {
    return `${body.slice(0, MAX_RESPONSE_BODY_LENGTH)}…`;
  }

  return body;
}

export function summarizeError(error: unknown): ErrorDiagnostic {
  if (!(error instanceof Error)) {
    return {
      name: typeof error,
      message: String(error),
    };
  }

  const diagnostic: ErrorDiagnostic = {
    name: error.name,
    message: error.message,
  };

  // SDK error classes (e.g. the OpenAI client used by the Workers AI adapter)
  // keep their useful identity on the constructor, not on `name`.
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

  const param = getErrorProperty(error, "param");
  if (param !== undefined) {
    diagnostic.param = param;
  }

  const requestId = getErrorProperty(error, "requestID");
  if (requestId !== undefined) {
    diagnostic.requestId = requestId;
  }

  const responseBody = getErrorProperty(error, "error");
  if (responseBody !== undefined) {
    diagnostic.responseBody = summarizeResponseBody(responseBody);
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

export function summarizeOutputSchema(
  schema: Record<string, unknown> | undefined,
): OutputSchemaDiagnostic | null {
  if (!schema) {
    return null;
  }

  const rawProperties = isRecord(schema.properties)
    ? schema.properties
    : Object.fromEntries(
        Object.entries(schema).filter(
          ([key]) => !["type", "required", "properties", "additionalProperties"].includes(key),
        ),
      );
  const required = Array.isArray(schema.required)
    ? schema.required.filter((field): field is string => typeof field === "string")
    : Object.keys(rawProperties);

  const properties: Record<string, string> = {};
  const unsupportedProperties: string[] = [];

  for (const [key, property] of Object.entries(rawProperties)) {
    const type =
      isRecord(property) && typeof property.type === "string" ? property.type : "unknown";
    properties[key] = type;
    if (!["string", "number", "integer", "boolean", "null", "array", "object"].includes(type)) {
      unsupportedProperties.push(key);
    }
  }

  return {
    propertyCount: Object.keys(rawProperties).length,
    properties,
    required,
    unsupportedProperties,
  };
}

export function summarizeAutomationStep(step: AutomationStep): Record<string, unknown> {
  const base = {
    key: step.key,
    type: step.type,
    hasCondition: step.when !== undefined,
  };

  if (step.type === "run_agent") {
    return {
      ...base,
      promptLength: step.prompt.length,
      context: step.context.map((item) =>
        item.source === "path"
          ? {
              source: item.source,
              path: item.path,
              fields: item.fields ?? null,
              exclude: item.exclude ?? null,
              label: item.label ?? null,
            }
          : {
              source: item.source,
              entity: item.entity,
              rowIdTemplate: typeof item.rowId === "string",
              fields: item.fields ?? null,
              exclude: item.exclude ?? null,
              label: item.label ?? null,
            },
      ),
      outputSchema: summarizeOutputSchema(step.outputSchema),
      tools: step.tools ?? [],
      maxIterations: step.maxIterations ?? null,
    };
  }

  if (step.type === "webhook") {
    return {
      ...base,
      method: step.method,
      urlHost: new URL(step.url).host,
      headerKeys: Object.keys(step.headers ?? {}),
    };
  }

  return {
    ...base,
    entity: step.entity,
    valueKeys: Object.keys(step.values),
    matchOnKeys: step.type === "upsert_row" ? Object.keys(step.matchOn) : undefined,
    hasRowIdTemplate: step.type === "update_row" ? typeof step.rowId === "string" : undefined,
  };
}

export function summarizeTrigger(trigger: OntologyEvent): Record<string, unknown> {
  return {
    id: trigger.id,
    type: trigger.type,
    entity: trigger.entity,
    rowId: trigger.rowId,
    rowKeys: Object.keys(trigger.row),
    previousRowKeys: trigger.previousRow ? Object.keys(trigger.previousRow) : [],
    sourceType: trigger.source.type,
    externalKind: trigger.external?.externalKind ?? null,
  };
}

export function buildAutomationStepFailureDiagnostics(options: {
  automationId: number;
  runId: number;
  workflowInstanceId: string | null;
  step: AutomationStep;
  stepIndex: number;
  stepCount: number;
  trigger: OntologyEvent;
  stepResults: Record<string, unknown>;
  error: unknown;
}): Record<string, unknown> {
  return {
    automationId: options.automationId,
    runId: options.runId,
    workflowInstanceId: options.workflowInstanceId,
    stepIndex: options.stepIndex,
    stepCount: options.stepCount,
    step: summarizeAutomationStep(options.step),
    trigger: summarizeTrigger(options.trigger),
    completedStepKeys: Object.keys(options.stepResults),
    error: summarizeError(options.error),
  };
}
