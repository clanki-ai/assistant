import { json } from '@tanstack/react-start'

import { isOntologyError } from '#/lib/ontology/errors.ts'

export function apiSuccess<T>(data: T, status = 200) {
  return json({ data }, { status })
}

export function apiError(
  code: string,
  message: string,
  status: number,
) {
  return json({ error: { code, message } }, { status })
}

export function handleApiError(error: unknown) {
  if (isOntologyError(error)) {
    return apiError(error.code, error.message, error.status)
  }

  console.error(error)
  return apiError('internal_error', 'An unexpected error occurred', 500)
}
