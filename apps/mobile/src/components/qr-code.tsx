import { PixelRatio, View } from "react-native";
import { encode } from "uqr";

const MAX_WIDTH = 280;

/** Black on white in every theme, because some cameras cannot read the reverse. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { border: 4 });
  // Whole pixels, or there would be thin lines between the squares.
  const side = Math.floor((MAX_WIDTH * PixelRatio.get()) / size) / PixelRatio.get();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{
        alignSelf: "center",
        width: side * size,
        height: side * size,
        borderRadius: 12,
        borderCurve: "continuous",
        backgroundColor: "#ffffff",
      }}
    >
      {data.flatMap((row, y) =>
        findDarkRuns(row).map(({ start, length }) => (
          <View
            key={`${start} ${y}`}
            style={{
              position: "absolute",
              left: start * side,
              top: y * side,
              width: length * side,
              height: side,
              backgroundColor: "#000000",
            }}
          />
        )),
      )}
    </View>
  );
}

/** One view for squares next to each other, because a code has thousands of squares. */
function findDarkRuns(row: readonly boolean[]) {
  const runs: Array<{ start: number; length: number }> = [];
  for (const [x, isDark] of row.entries()) {
    const last = runs.at(-1);
    if (isDark && last && last.start + last.length === x) {
      last.length += 1;
    } else if (isDark) {
      runs.push({ start: x, length: 1 });
    }
  }
  return runs;
}
