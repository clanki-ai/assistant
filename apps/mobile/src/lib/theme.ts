import { useColorScheme } from "react-native";

/** The same as in `styles.css` of the web app. */
const light = {
  background: "#ffffff",
  text: "#090b0c",
  mutedText: "#67787c",
  card: "#f1f3f3",
  border: "#e3e7e8",
  primary: "#bb4d00",
  primaryText: "#fffbeb",
  error: "#e7000b",
  link: "#bb4d00",
  added: "#d9f4ea",
  removed: "#fce4e5",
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
  link: "#fe9a00",
  added: "#0b2c22",
  removed: "#3a191b",
};

export function useColors(): typeof light {
  return useColorScheme() === "dark" ? dark : light;
}
