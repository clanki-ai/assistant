import { AppError } from "@clanki/contracts/errors";

export function parsePositiveIntParam(raw: string): number | null {
  return parsePositiveIntFromNumber(raw);
}

export function parsePositiveIntFromNumber(raw: string): number | null {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export function requirePositiveIntParam(raw: string, label: string): number {
  const id = parsePositiveIntParam(raw);
  if (id === null) {
    throw new AppError(`Invalid ${label}`, "validation_error", 400);
  }
  return id;
}

export function requirePositiveIntFromNumber(raw: string, label: string): number {
  const id = parsePositiveIntFromNumber(raw);
  if (id === null) {
    throw new AppError(`Invalid ${label}`, "validation_error", 400);
  }
  return id;
}
