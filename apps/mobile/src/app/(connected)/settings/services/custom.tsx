import { useRouter } from "expo-router";

import { McpConnectForm } from "#/components/mcp-connect-form.tsx";
import { Page } from "#/components/page.tsx";

export default function CustomServerScreen() {
  const router = useRouter();
  return (
    <Page hasTextField>
      <McpConnectForm
        onConnected={({ id }) =>
          router.replace({ pathname: "/settings/services/mcp/[id]", params: { id } })
        }
      />
    </Page>
  );
}
