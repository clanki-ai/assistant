import type { DiskSpace } from "@clanki/contracts/api/disk-space";

const UNITS = ["MB", "GB", "TB"] as const;

/** In steps of 1000, like the settings of a Mac and an iPhone. */
function formatBytes(bytes: number): string {
  let value = bytes / 1e6;
  let unit = 0;
  // From 999.5 on, it would round to 1000.
  while (value >= 999.5 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value < 10 ? Number(value.toFixed(1)) : Math.round(value)} ${UNITS[unit]}`;
}

export const describeDiskSpace = ({ free, total }: DiskSpace) =>
  `${formatBytes(free)} free of ${formatBytes(total)}`;
