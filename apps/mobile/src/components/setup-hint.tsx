import { useRouter } from "expo-router";

import { Button } from "#/components/button.tsx";

/** For errors that the user can fix in the settings, or that these explain. */
export function SetupHint() {
  const router = useRouter();
  return <Button label="Open settings" onPress={() => router.push("/settings")} />;
}
