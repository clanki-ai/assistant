import { useRouter } from "expo-router";

import { Button } from "#/components/button.tsx";

export function SetupHint() {
  const router = useRouter();
  return <Button label="Open settings" onPress={() => router.push("/settings/providers")} />;
}
