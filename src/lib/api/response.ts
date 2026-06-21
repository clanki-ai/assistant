import { json } from "@tanstack/react-start";
import type { z } from "zod";

import { isIntegrationError } from "#/lib/integrations/errors.ts";
import { isOntologyError, OntologyError } from "#/lib/ontology/errors.ts";

export function apiSuccess<T>(data: T, status = 200) {
  return json({ data }, { status });
}

export function apiError(code: string, message: string, status: number) {
  return json({ error: { code, message } }, { status });
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new OntologyError("Request body must be valid JSON", "invalid_json", 400);
    }

    throw error;
  }
}

function validationErrorMessage(
  result: z.ZodSafeParseError<unknown>,
  fallbackMessage: string,
): string {
  return result.error.issues[0]?.message ?? fallbackMessage;
}

function throwValidationError(
  result: z.ZodSafeParseError<unknown>,
  fallbackMessage: string,
): never {
  throw new OntologyError(validationErrorMessage(result, fallbackMessage), "validation_error", 400);
}

export async function parseApiBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  fallbackMessage = "Invalid request body",
): Promise<T> {
  const body = await parseJsonBody(request);
  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    throwValidationError(parsed, fallbackMessage);
  }

  return parsed.data;
}

export function parseApiQuery<T>(
  schema: z.ZodType<T>,
  query: unknown,
  fallbackMessage = "Invalid query parameters",
): T {
  const parsed = schema.safeParse(query);

  if (!parsed.success) {
    throwValidationError(parsed, fallbackMessage);
  }

  return parsed.data;
}

export async function runApiHandler(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof Response) {
      return error;
    }

    return handleApiError(error);
  }
}

export function handleApiError(error: unknown) {
  if (isOntologyError(error)) {
    return apiError(error.code, error.message, error.status);
  }

  if (isIntegrationError(error)) {
    return apiError(error.code, error.message, error.status);
  }

  console.error(error);
  return apiError("internal_error", "An unexpected error occurred", 500);
}
