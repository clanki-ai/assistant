import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/hello-frank")({
  component: HelloFrankPage,
});

function HelloFrankPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <p className="demo-title display-title m-0 text-center">hello frank</p>
    </main>
  );
}
