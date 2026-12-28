import { HStack, Image, type ImageProps, Link, Text, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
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
type Place = `app${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export type AppsWidgetConfiguration = Partial<Record<Place, string>> & {
  showNames: boolean;
};

/** Runs outside of the app, so it can use nothing else of this file. */
export function AppsWidget(
  { apps }: AppsWidgetProps,
  {
    configuration,
    colorScheme,
    widgetFamily,
    widgetRenderingMode,
  }: WidgetEnvironment<AppsWidgetConfiguration>,
) {
  "widget";
  const isWide = widgetFamily === "systemMedium";
  const all = ["app1", "app2", "app3", "app4", "app5", "app6", "app7", "app8"] as const;
  const chosen = all.slice(0, isWide ? 8 : 4).map((place) => ({
    place,
    app: apps.find(({ slug }) => slug === configuration[place]),
  }));
  const others = apps.filter((app) => !chosen.some((other) => other.app === app));
  const places = chosen.map(({ place, app }) => ({ place, app: app ?? others.shift() }));
  const half = places.length / 2;
  const filled = places.filter(({ app }) => app);
  const empty = places.filter(({ app }) => !app);
  const isOneRow = isWide && filled.length <= half;
  const rows = isOneRow
    ? [[...filled, ...empty].slice(0, half)]
    : [places.slice(0, half), places.slice(half)];
  const { showNames } = configuration;
  const [size, symbolSize, cornerRadius] = isOneRow
    ? showNames
      ? [60, 28, 16]
      : [68, 32, 18]
    : showNames
      ? [44, 21, 12]
      : [58, 27, 16];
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
        rows.map((row) => (
          <HStack key={row[0]?.place} spacing={4} modifiers={[fill]}>
            {row.map(({ place, app }) =>
              app ? (
                <Link key={place} destination={app.link}>
                  <VStack spacing={isOneRow ? 6 : 3} modifiers={[fill]}>
                    <Image
                      systemName={app.symbol}
                      modifiers={[
                        font({ size: symbolSize }),
                        foregroundStyle("#ffffff"),
                        frame({ width: size, height: size }),
                        background(
                          isTinted ? "#ffffff33" : app.color,
                          shapes.roundedRectangle({ cornerRadius }),
                        ),
                        accessibilityLabel(app.name),
                      ]}
                    />
                    {showNames && (
                      <Text
                        modifiers={[
                          font({ size: isOneRow ? 12 : 10, weight: "medium" }),
                          foregroundStyle(isDark ? "#ffffff" : "#000000"),
                          lineLimit(1),
                        ]}
                      >
                        {app.name}
                      </Text>
                    )}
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
