import { useColorScheme } from "react-native";

/** As in `styles.css` of the web app, but with more contrast, because a phone has more on cards. */
const light = {
  background: "#ffffff",
  text: "#090b0c",
  mutedText: "#5b6b6f",
  card: "#f1f3f3",
  /** Of a button that is not the main one. */
  control: "#dce2e4",
  fieldBorder: "#7d8b8f",
  border: "#d5dcde",
  primary: "#bb4d00",
  primaryText: "#fffbeb",
  error: "#cf0010",
  link: "#bb4d00",
  success: "rgba(0, 188, 125, 0.25)",
  added: "#d9f4ea",
  removed: "#fce4e5",
  scrim: "rgba(0, 0, 0, 0.3)",
  /** Around Clanki's cream face, which a light page would swallow. */
  faceEdge: "#cfa468",
};
const dark: typeof light = {
  background: "#090b0c",
  text: "#f9fbfb",
  mutedText: "#9ca8ab",
  card: "#1a2022",
  control: "#2f3a3d",
  fieldBorder: "#647276",
  border: "#2e373a",
  primary: "#bb4d00",
  primaryText: "#fffbeb",
  error: "#ff6467",
  link: "#ff8a3d",
  success: "rgba(0, 188, 125, 0.25)",
  added: "#0b2c22",
  removed: "#3a191b",
  scrim: "rgba(0, 0, 0, 0.65)",
  faceEdge: "transparent",
};

export function useColors(): typeof light {
  return useColorScheme() === "dark" ? dark : light;
}
