import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
  extendZodWithOpenApi,
} from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'

import { columnTypeSchema } from '#/lib/ontology/types.ts'

extendZodWithOpenApi(z)

const identifierDescription =
  'Lowercase identifier starting with a letter; only letters, numbers, and underscores.'

const registry = new OpenAPIRegistry()

const ApiErrorSchema = registry.register(
  'ApiError',
  z.object({
    error: z.object({
      code: z.string().openapi({ example: 'validation_error' }),
      message: z.string().openapi({ example: 'Invalid request body' }),
    }),
  }),
)

const EntitySchema = registry.register(
  'Entity',
  z.object({
    id: z.number().int().openapi({ example: 1 }),
    name: z.string().openapi({ example: 'person' }),
    createdAt: z.string().datetime().openapi({ example: '2026-06-07T12:00:00.000Z' }),
  }),
)

const LinkSchema = registry.register(
  'Link',
  z.object({
    id: z.number().int().openapi({ example: 1 }),
    source: z.string().nullable().openapi({ example: 'person' }),
    target: z.string().nullable().openapi({ example: 'company' }),
    linkName: z.string().openapi({ example: 'employer' }),
    columnName: z.string().openapi({ example: 'employer_id' }),
    createdAt: z.string().datetime().openapi({ example: '2026-06-07T12:00:00.000Z' }),
  }),
)

const EntityListResponseSchema = registry.register(
  'EntityListResponse',
  z.object({
    data: z.array(EntitySchema),
  }),
)

const EntityResponseSchema = registry.register(
  'EntityResponse',
  z.object({
    data: EntitySchema,
  }),
)

const LinkListResponseSchema = registry.register(
  'LinkListResponse',
  z.object({
    data: z.array(LinkSchema),
  }),
)

const LinkResponseSchema = registry.register(
  'LinkResponse',
  z.object({
    data: LinkSchema,
  }),
)

const CreateEntityRequestSchema = registry.register(
  'CreateEntityRequest',
  z.object({
    name: z.string().openapi({
      description: identifierDescription,
      example: 'person',
    }),
    columns: z
      .array(
        z.object({
          name: z.string().openapi({ example: 'email' }),
          type: columnTypeSchema,
          required: z.boolean().optional().default(false),
        }),
      )
      .default([])
      .openapi({
        description: 'Extra columns added to the entity table besides `id`.',
      }),
  }),
)

const CreateLinkRequestSchema = registry.register(
  'CreateLinkRequest',
  z.object({
    source: z.string().openapi({ example: 'person' }),
    target: z.string().openapi({ example: 'company' }),
    linkName: z.string().openapi({ example: 'employer' }),
    required: z.boolean().optional().default(false),
  }),
)

function errorResponse(description: string) {
  return {
    description,
    content: {
      'application/json': {
        schema: ApiErrorSchema,
      },
    },
  } as const
}

registry.registerPath({
  method: 'get',
  path: '/api/entities',
  summary: 'List entities',
  description: 'Returns all registered ontology entities, sorted by name.',
  tags: ['Entities'],
  responses: {
    200: {
      description: 'Entity list',
      content: {
        'application/json': {
          schema: EntityListResponseSchema,
        },
      },
    },
    500: errorResponse('Unexpected server error'),
  },
})

registry.registerPath({
  method: 'post',
  path: '/api/entities',
  summary: 'Create entity',
  description:
    'Registers a new entity and creates its backing table. Entity names must be unique.',
  tags: ['Entities'],
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: CreateEntityRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Entity created',
      content: {
        'application/json': {
          schema: EntityResponseSchema,
        },
      },
    },
    400: errorResponse('Validation failed or duplicate column names in request'),
    409: errorResponse('Entity name already exists'),
    500: errorResponse('Entity created but could not be loaded'),
  },
})

registry.registerPath({
  method: 'get',
  path: '/api/links',
  summary: 'List links',
  description: 'Returns all registered ontology links between entities.',
  tags: ['Links'],
  responses: {
    200: {
      description: 'Link list',
      content: {
        'application/json': {
          schema: LinkListResponseSchema,
        },
      },
    },
    500: errorResponse('Unexpected server error'),
  },
})

registry.registerPath({
  method: 'post',
  path: '/api/links',
  summary: 'Create link',
  description:
    'Adds a foreign-key column on the source entity table referencing the target entity. The column name is derived as `{linkName}_id`.',
  tags: ['Links'],
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: CreateLinkRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Link created',
      content: {
        'application/json': {
          schema: LinkResponseSchema,
        },
      },
    },
    400: errorResponse('Validation failed or source equals target'),
    404: errorResponse('Source or target entity not found'),
    409: errorResponse('Link or derived column already exists on source'),
    500: errorResponse('Link created but could not be loaded'),
  },
})

export function generateOpenApiDocument(serverUrl = '/') {
  const generator = new OpenApiGeneratorV3(registry.definitions)

  return generator.generateDocument({
    openapi: '3.0.3',
    info: {
      title: 'Ontology Server API',
      version: '1.0.0',
      description: [
        'HTTP API for managing an ontology registry backed by Cloudflare D1.',
        '',
        'Creating an entity registers metadata and creates a dynamic SQLite table.',
        'Creating a link adds a foreign-key column on the source entity table.',
        '',
        `Identifiers (${identifierDescription}) are used for entity names, column names, and link names.`,
      ].join('\n'),
    },
    servers: [{ url: serverUrl }],
    tags: [
      {
        name: 'Entities',
        description: 'Register entity types and their backing tables.',
      },
      {
        name: 'Links',
        description: 'Define foreign-key relationships between entities.',
      },
    ],
  })
}
