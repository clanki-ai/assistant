import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { generateOpenApiDocument } from '../src/lib/api/openapi.ts'

const outputPath = resolve(import.meta.dirname, '../openapi.json')
const document = generateOpenApiDocument('http://localhost:3000')

writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`)
console.log(`Wrote ${outputPath}`)
