import { json } from "@tanstack/react-start";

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
