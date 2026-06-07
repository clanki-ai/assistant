import { Link, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({ component: App });

function App() {
  return (
    <main className="page-wrap px-4 py-12">
      <h1 className="display-title text-4xl font-bold text-[var(--sea-ink)] sm:text-5xl">
        ontology
      </h1>
      <p className="mt-4 max-w-2xl text-base text-[var(--sea-ink-soft)]">
        Blank TanStack Start template with React, Tailwind CSS, Drizzle ORM, and Cloudflare Workers
        deployment.
      </p>
      <p className="mt-6">
        <Link
          to="/chat"
          className="inline-flex items-center rounded-full border border-[var(--chip-line)] bg-[var(--chip-bg)] px-4 py-2 text-sm font-semibold text-[var(--sea-ink)] no-underline shadow-[0_8px_24px_rgba(30,90,72,0.08)] transition-colors hover:bg-[var(--link-bg-hover)]"
        >
          Open Workers AI chat
        </Link>
      </p>
    </main>
  );
}
