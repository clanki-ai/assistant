import { createContext, use } from "react";
import { useColorScheme } from "react-native";

/** As in `styles.css` of the web app. */
const light = {
  background: "#f1f5f4",
  text: "#10262a",
  mutedText: "#48636a",
  card: "#ffffff",
  /** Of a button that is not the main one. */
  control: "#d3e0df",
  controlEdge: "transparent",
  fieldBorder: "#6b8589",
  border: "#cfdcdb",
  primary: "#0f4c55",
  primaryText: "#fffbeb",
  /** Behind what the user wrote. */
  bubble: "#c2d9d9",
  error: "#cf0010",
  /** Of a button that deletes something. */
  destructive: "#cf0010",
  destructiveText: "#f1f5f4",
  link: "#0f5e69",
  added: "#d9f4ea",
  removed: "#fce4e5",
  scrim: "rgba(0, 0, 0, 0.3)",
  /** Around Clanki's cream face, which a light page would swallow. */
  faceEdge: "#cfa468",
};
type Colors = typeof light;

const dark: Colors = {
  background: "#0a1d21",
  text: "#eff6f5",
  mutedText: "#a3bcbf",
  card: "#16353b",
  control: "#1f464e",
  controlEdge: "transparent",
  fieldBorder: "#6f9297",
  border: "#264a51",
  primary: "#a5dcdc",
  primaryText: "#0a2a2f",
  bubble: "#1d4a52",
  error: "#ff7f81",
  destructive: "#ff7f81",
  destructiveText: "#0a1d21",
  link: "#8fd3d4",
  added: "#0f3f33",
  removed: "#4a2327",
  scrim: "rgba(0, 0, 0, 0.65)",
  faceEdge: "transparent",
};

/** The sidebar is dark in both themes. */
const onSidebar: Colors = {
  ...dark,
  text: "#eef6f5",
  mutedText: "#b5d0d1",
  card: "#23656f",
  border: "#2b6a74",
  link: "#a5dcdc",
  error: "#ffb4ab",
};
export const lightSidebar: Colors = { ...onSidebar, background: "#0f4c55" };
export const darkSidebar: Colors = { ...onSidebar, background: "#0c3a42" };

/** The lamp of Clanki, and what it asks. Only where it waits for the user. */
export const ATTENTION = "#ffcf5c";

/** On `ATTENTION`, and the same in both themes. */
export const requestColors: Colors = {
  ...light,
  background: "#fff9e6",
  mutedText: "#57430c",
  card: "#ffe29c",
  // The same as the web app: with a fill it would look like the main button until that one is ready.
  control: "transparent",
  controlEdge: "#7d5316",
  fieldBorder: "#7d5316",
  border: "#c4951f",
  error: "#8f1414",
  destructive: "#8f1414",
  destructiveText: "#fff9e6",
  link: "#0f4c55",
  added: "#b9e8d4",
  removed: "#f8c9cb",
};

/** For what comes after it. Bright buttons would shout louder than the lamp. */
const lightLaterRequest: Colors = {
  ...light,
  control: "transparent",
  controlEdge: light.fieldBorder,
  destructive: "#a81c1c",
  destructiveText: "#fffbeb",
};
const darkLaterRequest: Colors = {
  ...dark,
  control: "transparent",
  controlEdge: dark.fieldBorder,
  primary: "#277683",
  primaryText: "#fffbeb",
  destructive: "#b3393f",
  destructiveText: "#fffbeb",
};

export const useLaterRequestColors = () =>
  useColorScheme() === "dark" ? darkLaterRequest : lightLaterRequest;

/** For a part of the screen that lies on another color. */
export const ColorsContext = createContext<Colors | null>(null);

export function useColors(): Colors {
  const colors = useColorScheme() === "dark" ? dark : light;
  return use(ColorsContext) ?? colors;
}
