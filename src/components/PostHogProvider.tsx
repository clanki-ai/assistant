import { PostHogProvider as PostHogReactProvider } from "@posthog/react";

import PostHogIdentify from "#/components/PostHogIdentify.tsx";
import {
  getPostHogClientOptions,
  getPostHogProjectToken,
  isPostHogConfigured,
} from "#/lib/posthog/config.ts";

export default function PostHogProvider({ children }: { children: React.ReactNode }) {
  const apiKey = getPostHogProjectToken();

  if (!isPostHogConfigured() || !apiKey) {
    return children;
  }

  return (
    <PostHogReactProvider apiKey={apiKey} options={getPostHogClientOptions()}>
      <PostHogIdentify />
      {children}
    </PostHogReactProvider>
  );
}
