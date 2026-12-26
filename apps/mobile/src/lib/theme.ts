import { useColorScheme } from "react-native";

/** The colors of the web app, which has them in `styles.css`. */
const light = {
  background: "#ffffff",
  text: "#090b0c",
  mutedText: "#67787c",
  card: "#f1f3f3",
  border: "#e3e7e8",
  primary: "#bb4d00",
  primaryText: "#fffbeb",
  error: "#e7000b",
};
const dark: typeof light = {
  background: "#090b0c",
  text: "#f9fbfb",
  mutedText: "#9ca8ab",
  card: "#161b1d",
  border: "#22292b",
  primary: "#973c00",
  primaryText: "#fffbeb",
  error: "#ff6467",
};

export function useColors(): typeof light {
  return useColorScheme() === "dark" ? dark : light;
}
