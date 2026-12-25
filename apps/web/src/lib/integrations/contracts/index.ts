import { gmailContract } from "./gmail.ts";
import type { IntegrationContract } from "./types.ts";

export type { IntegrationContract } from "./types.ts";
export { gmailContract } from "./gmail.ts";

const contractsByType: Record<string, IntegrationContract> = {
  gmail: gmailContract,
};

export function getIntegrationContract(type: string): IntegrationContract | undefined {
  return contractsByType[type];
}

export function listIntegrationContracts(): IntegrationContract[] {
  return Object.values(contractsByType);
}
