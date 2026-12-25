import { listIntegrationContracts } from "./contracts/index.ts";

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
