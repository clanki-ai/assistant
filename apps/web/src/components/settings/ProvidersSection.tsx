import { useQuery } from "@tanstack/react-query";

import { aiProviderQueryOptions } from "#/lib/api/ai-provider.ts";
import type { AiProviderInfo } from "#/lib/api/schemas.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";

export default function ProvidersSection() {
  const { data, error } = useQuery(aiProviderQueryOptions);

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }
  if (!data) {
    return <p className="m-0 text-muted-foreground">Loading…</p>;
  }
  if (!data.provider) {
    return (
      <Alert>
        <AlertDescription>
          {data.configured
            ? `AI_PROVIDER is set to "${data.configured}", which this version does not support.`
            : "No AI provider is configured. Set AI_PROVIDER to use chat and AI automation steps."}
        </AlertDescription>
      </Alert>
    );
  }
  return <ProviderDetails provider={data.provider} />;
}

function ProviderDetails({ provider }: { provider: NonNullable<AiProviderInfo["provider"]> }) {
  const { status } = provider;
  const signedIn = status.state === "signed-in";

  return (
    <ItemGroup>
      <Item variant="outline" role="listitem">
        <ItemContent>
          <ItemTitle>{provider.displayName}</ItemTitle>
          <ItemDescription className="line-clamp-none">
            {signedIn
              ? [
                  status.account,
                  status.expiresAt && `Signed in until ${formatEntityDate(status.expiresAt)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : status.message}
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <Badge variant={signedIn ? "default" : "secondary"}>
            {signedIn ? "Signed in" : "Signed out"}
          </Badge>
        </ItemActions>
      </Item>
      <Item variant="outline" role="listitem">
        <ItemContent>
          <ItemTitle>Chat model</ItemTitle>
          <ItemDescription>{provider.models.chat}</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="outline" role="listitem">
        <ItemContent>
          <ItemTitle>Automation model</ItemTitle>
          <ItemDescription>{provider.models.automation}</ItemDescription>
        </ItemContent>
      </Item>
    </ItemGroup>
  );
}
