/** The messages go on below the header. */
export const CHAT_HEADER = {
  headerTransparent: true,
  // iOS blurs the wrong end of a list that is upside down, so the screen has its own fade.
  scrollEdgeEffects: { top: "hidden", bottom: "hidden", left: "hidden", right: "hidden" },
} as const;
