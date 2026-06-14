import { listIntegrationContracts } from "./contracts/index.ts";

export function listIntegrationReservedEntityNames(): string[] {
  const names = new Set<string>();

  for (const contract of listIntegrationContracts()) {
    for (const entity of contract.entities) {
      names.add(entity.name);
    }
  }

  return [...names].toSorted();
}

export function isIntegrationReservedEntityName(name: string): boolean {
  for (const contract of listIntegrationContracts()) {
    for (const entity of contract.entities) {
      if (entity.name === name) {
        return true;
      }
    }
  }

  return false;
}
