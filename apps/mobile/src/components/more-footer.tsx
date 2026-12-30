import { ActivityIndicator, View } from "react-native";

import { LoadError } from "#/components/load-error.tsx";

type MoreFooterProps = {
  what: string;
  isPending: boolean;
  error: Error | null;
  onRetry: () => void;
};

/** Below a list that loads more when the user reaches its end. */
export function MoreFooter({ what, isPending, error, onRetry }: MoreFooterProps) {
  return isPending || error ? (
    <View style={{ paddingVertical: 20, paddingHorizontal: 16 }}>
      {isPending ? (
        <ActivityIndicator accessibilityLabel={`Loading more ${what}`} />
      ) : (
        <LoadError
          title={`Could not load more ${what}`}
          error={error}
          isRetrying={false}
          onRetry={onRetry}
        />
      )}
    </View>
  ) : null;
}
