import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceApi } from "@clanki/contracts/api/endpoints";

import { deleteSpace, listSpaces, renameSpace } from "#/lib/spaces/spaces.ts";

export const spaceRoute = defineRoute(spaceApi, {
  PATCH: ({ params, readBody }) =>
    Effect.gen(function* () {
      const { name } = yield* readBody();
      yield* renameSpace(params.id, name);
      return yield* listSpaces;
    }),
  DELETE: ({ params }) =>
    Effect.gen(function* () {
      yield* deleteSpace(params.id);
      return yield* listSpaces;
    }),
});
