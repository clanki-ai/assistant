export default function ExplorePagePending() {
  return (
    <div className="rise-in space-y-5" aria-busy="true" aria-label="Loading page">
      <div className="space-y-2">
        <div className="h-8 w-40 animate-pulse rounded-lg bg-[var(--surface)]" />
        <div className="h-4 w-full max-w-md animate-pulse rounded bg-[var(--surface)]" />
      </div>
      <div className="space-y-3">
        <div className="h-20 animate-pulse rounded-xl bg-[var(--surface)]" />
        <div className="h-20 animate-pulse rounded-xl bg-[var(--surface)]" />
        <div className="h-20 animate-pulse rounded-xl bg-[var(--surface)]" />
      </div>
    </div>
  );
}
