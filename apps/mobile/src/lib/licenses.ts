import found from "virtual:licenses";

import { licensesSchema } from "@clanki/contracts/licenses";
import { parseUnknown } from "@clanki/contracts/parse";

export const licenses = parseUnknown(
  licensesSchema,
  found,
  "The list of licenses is not readable.",
);
