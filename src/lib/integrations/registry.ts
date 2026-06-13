import type { IntegrationType, IntegrationTypeInfo } from "./types.ts";
import { getIntegrationContract, listIntegrationContracts } from "./contracts/index.ts";
import type { IntegrationContract } from "./contracts/types.ts";

const integrationTypeInfo: Record<IntegrationType, Omit<IntegrationTypeInfo, "contractVersion">> = {
  gmail: {
    type: "gmail",
    displayName: "Gmail",
    description: "Import email messages and contacts into the ontology.",
    requiresAuth: true,
  },
};

export function listIntegrationTypes(): IntegrationTypeInfo[] {
  return listIntegrationContracts().map((contract) => {
    const info = integrationTypeInfo[contract.type as IntegrationType];
    return {
      ...info,
      contractVersion: contract.version,
    };
  });
}

export function getIntegrationTypeInfo(type: string): IntegrationTypeInfo | undefined {
  const contract = getIntegrationContract(type);
  if (!contract) {
    return undefined;
  }

  const info = integrationTypeInfo[contract.type as IntegrationType];
  if (!info) {
    return undefined;
  }

  return {
    ...info,
    contractVersion: contract.version,
  };
}

export function requireIntegrationContract(type: string): IntegrationContract {
  const contract = getIntegrationContract(type);
  if (!contract) {
    throw new Error(`Unknown integration type: ${type}`);
  }
  return contract;
}
