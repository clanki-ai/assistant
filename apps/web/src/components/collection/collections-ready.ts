export function allCollectionsReady(...flags: boolean[]) {
  return flags.every(Boolean);
}
