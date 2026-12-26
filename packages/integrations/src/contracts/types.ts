import type { IntegrationType } from "@clanki/contracts/integrations/types";
import type { CoreTypeName, EntityColumn } from "@clanki/contracts/ontology/types";

type IntegrationContractEntity = {
  name: CoreTypeName;
  columns: EntityColumn[];
};

type IntegrationContractLink = {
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
