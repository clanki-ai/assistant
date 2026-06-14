import AppHeader from "#/components/AppHeader.tsx";

type ExploreShellProps = {
  title: string;
  backTo?: {
    to: string;
    params?: Record<string, string>;
    label?: string;
  };
  children: React.ReactNode;
};

export default function ExploreShell({ title, backTo, children }: ExploreShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <AppHeader title={title} backTo={backTo} />

      <main className="flex-1 overflow-y-auto px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto w-full max-w-2xl">{children}</div>
      </main>
    </div>
  );
}
