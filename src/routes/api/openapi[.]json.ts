import { createFileRoute } from '@tanstack/react-router'
import { json } from '@tanstack/react-start'

import { generateOpenApiDocument } from '#/lib/api/openapi.ts'

export const Route = createFileRoute('/api/openapi.json')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const serverUrl = `${url.protocol}//${url.host}`

        return json(generateOpenApiDocument(serverUrl), {
          headers: {
            'Cache-Control': 'public, max-age=300',
          },
        })
      },
    },
  },
})
