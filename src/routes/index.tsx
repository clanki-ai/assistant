import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: App })

function App() {
  return (
    <main className="page-wrap px-4 py-12">
      <h1 className="display-title text-4xl font-bold text-[var(--sea-ink)] sm:text-5xl">
        ontology
      </h1>
      <p className="mt-4 max-w-2xl text-base text-[var(--sea-ink-soft)]">
        Blank TanStack Start template with React, Tailwind CSS, Drizzle ORM, and
        Cloudflare Workers deployment.
      </p>
    </main>
  )
}
