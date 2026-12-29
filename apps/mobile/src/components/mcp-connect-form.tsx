import { useState } from "react";

import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import { BodyText } from "#/components/body-text.tsx";
import { McpSignIn } from "#/components/mcp-sign-in.tsx";
import { TextField } from "#/components/text-field.tsx";
import { connectMcpServer } from "#/lib/mcp-sign-in.ts";

export function McpConnectForm({
  onConnected,
}: {
  onConnected: (server: McpServerRecord) => void;
}) {
  const [url, setUrl] = useState("");
  return (
    <McpSignIn
      name="the MCP server"
      catalogId={null}
      label="Connect"
      isDisabled={url.trim() === ""}
      write={connectMcpServer({ url: url.trim() })}
      onConnected={onConnected}
    >
      <BodyText isMuted>Only add MCP servers that you trust.</BodyText>
      <TextField
        accessibilityLabel="Address of the MCP server"
        placeholder="https://mcp.example.com/mcp"
        keyboardType="url"
        value={url}
        onChangeText={setUrl}
      />
    </McpSignIn>
  );
}
