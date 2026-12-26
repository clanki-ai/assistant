import type { IntegrationType } from "@clanki/contracts/integrations/types";
import type { CoreTypeName, EntityColumn } from "@clanki/contracts/ontology/types";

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
