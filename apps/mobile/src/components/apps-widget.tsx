import { HStack, Image, type ImageProps, Link, Text, VStack } from "@expo/ui/swift-ui";
import {
  background,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  multilineTextAlignment,
  padding,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import type { WidgetEnvironment } from "expo-widgets";

type WidgetApp = {
  slug: string;
  name: string;
  link: string;
  symbol: NonNullable<ImageProps["systemName"]>;
  color: string;
};
export type AppsWidgetProps = { apps: WidgetApp[] };
export type AppsWidgetConfiguration = {
  topLeft?: string;
  topRight?: string;
  bottomLeft?: string;
  bottomRight?: string;
};

/** Runs outside of the app, so it can use nothing else of this file. */
export function AppsWidget(
  { apps }: AppsWidgetProps,
  { configuration, colorScheme, widgetRenderingMode }: WidgetEnvironment<AppsWidgetConfiguration>,
) {
  "widget";
  const chosen = (["topLeft", "topRight", "bottomLeft", "bottomRight"] as const).map((place) => ({
    place,
    app: apps.find(({ slug }) => slug === configuration[place]),
  }));
  const others = apps.filter((app) => !chosen.some((other) => other.app === app));
  const places = chosen.map(({ place, app }) => ({ place, app: app ?? others.shift() }));
  const isDark = colorScheme === "dark";
  // iOS then makes every color the same, which would hide the symbol.
  const isTinted = widgetRenderingMode === "accented";
  const fill = frame({ maxWidth: Infinity, maxHeight: Infinity });
  return (
    <VStack
      spacing={4}
      modifiers={[
        padding({ all: 10 }),
        fill,
        containerBackground(isDark ? "#161b1d" : "#ffffff", "widget"),
      ]}
    >
      {apps.length === 0 ? (
        <Text modifiers={[font({ textStyle: "footnote" }), multilineTextAlignment("center")]}>
          Open Clanki to see your apps here
        </Text>
      ) : (
        [places.slice(0, 2), places.slice(2)].map((row) => (
          <HStack key={row[0]?.place} spacing={4} modifiers={[fill]}>
            {row.map(({ place, app }) =>
              app ? (
                <Link key={place} destination={app.link}>
                  <VStack spacing={3} modifiers={[fill]}>
                    <Image
                      systemName={app.symbol}
                      modifiers={[
                        font({ size: 21 }),
                        foregroundStyle("#ffffff"),
                        frame({ width: 44, height: 44 }),
                        background(
                          isTinted ? "#ffffff33" : app.color,
                          shapes.roundedRectangle({ cornerRadius: 12 }),
                        ),
                      ]}
                    />
                    <Text
                      modifiers={[
                        font({ size: 10, weight: "medium" }),
                        foregroundStyle(isDark ? "#ffffff" : "#000000"),
                        lineLimit(1),
                      ]}
                    >
                      {app.name}
                    </Text>
                  </VStack>
                </Link>
              ) : (
                <Text key={place} modifiers={[fill]}>
                  {" "}
                </Text>
              ),
            )}
          </HStack>
        ))
      )}
    </VStack>
  );
}
