import type { IntegrationType } from "#/lib/integrations/types.ts";
import type { CoreTypeName, EntityColumn } from "#/lib/ontology/types.ts";

export type IntegrationContractEntity = {
  name: CoreTypeName;
  columns: EntityColumn[];
};

export type IntegrationContractLink = {
  source: string;
  target: string;
  linkName: string;
};

export type IntegrationContract = {
  type: IntegrationType;
  version: number;
  entities: IntegrationContractEntity[];
  links: IntegrationContractLink[];
};
