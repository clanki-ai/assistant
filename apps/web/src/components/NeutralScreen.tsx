type NeutralScreenProps = {
  message?: string;
};

export default function NeutralScreen({ message = "Loading…" }: NeutralScreenProps) {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-background text-sm text-muted-foreground"
      aria-live="polite"
      aria-busy="true"
      data-testid="neutral-screen"
    >
      {message}
    </div>
  );
}
