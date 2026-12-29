import { openBrowserAsync } from "expo-web-browser";
import { useState } from "react";

import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";

type OpenPageProps = { label: string; url: string; isPrimary?: boolean };

export function OpenPage({ label, url, isPrimary = false }: OpenPageProps) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ErrorAlert title="Could not open the page" error={error} />
      <Button
        label={label}
        isPrimary={isPrimary}
        isSmall
        onPress={() => {
          setError(null);
          openBrowserAsync(url).catch(() => setError(`Open ${url} in your browser.`));
        }}
      />
    </>
  );
}
