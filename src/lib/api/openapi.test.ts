import { describe, expect, it } from 'vitest'

import { generateOpenApiDocument } from './openapi.ts'

describe('generateOpenApiDocument', () => {
  it('documents all ontology API endpoints', () => {
    const document = generateOpenApiDocument('https://example.com')

    expect(document.openapi).toBe('3.0.3')
    expect(document.info.title).toBe('Ontology Server API')
    expect(document.servers).toEqual([{ url: 'https://example.com' }])

    const paths = document.paths ?? {}
    expect(Object.keys(paths).sort()).toEqual([
      '/api/entities',
      '/api/links',
    ])

    expect(paths['/api/entities']).toMatchObject({
      get: { summary: 'List entities' },
      post: { summary: 'Create entity' },
    })
    expect(paths['/api/links']).toMatchObject({
      get: { summary: 'List links' },
      post: { summary: 'Create link' },
    })
  })
})
