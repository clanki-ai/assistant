import { createEntity, listEntities } from '#/lib/ontology/entities.ts'
import { createLink, listLinks } from '#/lib/ontology/links.ts'
import {
  createEntitySchema,
  createLinkSchema,
} from '#/lib/ontology/types.ts'

import {
  createEntityDef,
  createLinkDef,
  listEntitiesDef,
  listLinksDef,
} from './definitions.ts'
import { runOntologyTool } from './run.ts'

export function createOntologyServerTools() {
  return [
    listEntitiesDef.server(async () => runOntologyTool(() => listEntities())),
    createEntityDef.server(async (input) => {
      const parsed = createEntitySchema.parse(input)
      return runOntologyTool(() => createEntity(parsed))
    }),
    listLinksDef.server(async () => runOntologyTool(() => listLinks())),
    createLinkDef.server(async (input) => {
      const parsed = createLinkSchema.parse(input)
      return runOntologyTool(() => createLink(parsed))
    }),
  ]
}
