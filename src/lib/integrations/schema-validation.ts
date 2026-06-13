import { IntegrationError } from "./errors.ts";
import type { EntityColumn } from "#/lib/ontology/types.ts";

export function findMissingContractColumns(
  existingColumns: EntityColumn[],
  contractColumns: EntityColumn[],
): EntityColumn[] {
  const existingByName = new Map(
    existingColumns.filter((column) => column.name !== "id").map((column) => [column.name, column]),
  );

  const missing: EntityColumn[] = [];

  for (const contractColumn of contractColumns) {
    const existing = existingByName.get(contractColumn.name);
    if (!existing) {
      missing.push(contractColumn);
      continue;
    }

    if (existing.type !== contractColumn.type) {
      throw new IntegrationError(
        `Entity column "${contractColumn.name}" has type ${existing.type}, expected ${contractColumn.type}`,
        "schema_conflict",
        409,
      );
    }

    if (contractColumn.required && !existing.required) {
      throw new IntegrationError(
        `Entity column "${contractColumn.name}" must be required for this integration contract`,
        "schema_conflict",
        409,
      );
    }
  }

  return missing;
}
