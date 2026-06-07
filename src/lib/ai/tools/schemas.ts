import { z } from 'zod'

export const toolErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
})

export const entitySchema = z.object({
  id: z.number(),
  name: z.string(),
  createdAt: z.coerce.date(),
})

export const linkSchema = z.object({
  id: z.number(),
  source: z.string().nullable(),
  target: z.string().nullable(),
  linkName: z.string(),
  columnName: z.string(),
  createdAt: z.coerce.date(),
})

export function apiDataResponseSchema<T extends z.ZodType>(dataSchema: T) {
  return z.union([z.object({ data: dataSchema }), toolErrorBodySchema])
}

export const listEntitiesOutputSchema = apiDataResponseSchema(
  z.array(entitySchema),
)

export const createEntityOutputSchema = apiDataResponseSchema(entitySchema)

export const listLinksOutputSchema = apiDataResponseSchema(z.array(linkSchema))

export const createLinkOutputSchema = apiDataResponseSchema(linkSchema)
