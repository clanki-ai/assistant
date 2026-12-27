import type { IntegrationType } from "@clanki/contracts/integrations/types";
import type { EntityColumn } from "@clanki/contracts/ontology/types";

type DescribedColumn = EntityColumn & { description: string };

export type IntegrationContract = {
  type: IntegrationType;
  version: number;
  /** Gets another name when the user already has a table with this one. */
  table: { name: string; description: string; columns: DescribedColumn[] };
  /** Columns that a query sorts or filters by. Each needs a measurement that shows the need. */
  indexes: string[];
};
