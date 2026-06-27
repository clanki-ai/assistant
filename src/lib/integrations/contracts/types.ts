import type { IntegrationType } from "#/lib/integrations/types.ts";
import type { EntityColumn } from "#/lib/ontology/types.ts";

export type IntegrationLinkRule = {
  linkName: string;
  targetEntity: string;
  matchOn: string;
};

export type IntegrationContractEntity = {
  name: string;
  description?: string;
  columns: EntityColumn[];
};

export type IntegrationContractLink = {
  source: string;
  target: string;
  linkName: string;
  required?: boolean;
};

export type IntegrationContractMapping = {
  externalKind: string;
  targetEntity: string;
  fieldMap: Record<string, string>;
  linkRules?: IntegrationLinkRule[];
};

export type IntegrationContract = {
  type: IntegrationType;
  version: number;
  entities: IntegrationContractEntity[];
  links: IntegrationContractLink[];
  mappings: IntegrationContractMapping[];
};
