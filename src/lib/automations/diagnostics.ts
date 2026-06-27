import type { AutomationStep, OntologyEvent } from "./types.ts";

type ErrorDiagnostic = {
  name: string;
  message: string;
  code?: unknown;
  cause?: ErrorDiagnostic;
};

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

export function summarizeError(error: unknown): ErrorDiagnostic {
  if (!(error instanceof Error)) {
    return {
      name: typeof error,
      message: String(error),
    };
  }

  const cause = getErrorProperty(error, "cause");
  return {
    name: error.name,
    message: error.message,
    code: getErrorProperty(error, "code"),
    cause: cause === undefined ? undefined : summarizeError(cause),
  };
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
