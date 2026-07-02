import { AppError } from "#/lib/errors.ts";

export function parsePositiveIntFromNumber(raw: string): number | null {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export function parsePositiveIntParam(raw: string): number | null {
  return parsePositiveIntFromNumber(raw);
}

export function requirePositiveIntParam(raw: string, label: string): number {
  const id = parsePositiveIntParam(raw);
  if (id === null) {
    throw new AppError(`Invalid ${label}`, "validation_error", 400);
  }
  return id;
}

export function requirePositiveIntFromNumber(raw: string, label: string): number {
  return requirePositiveIntParam(raw, label);
}
