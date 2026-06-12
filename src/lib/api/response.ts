import { json } from "@tanstack/react-start";

import { isOntologyError, OntologyError } from "#/lib/ontology/errors.ts";

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new OntologyError("Invalid JSON body", "validation_error", 400);
  }
}

export function apiSuccess<T>(data: T, status = 200) {
  return json({ data }, { status });
}

export function apiError(code: string, message: string, status: number) {
  return json({ error: { code, message } }, { status });
}

export function handleApiError(error: unknown) {
  if (isOntologyError(error)) {
    return apiError(error.code, error.message, error.status);
  }

  console.error(error);
  return apiError("internal_error", "An unexpected error occurred", 500);
}
