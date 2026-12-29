import { expect, it } from "vite-plus/test";

import { describeDiskSpace } from "./disk-space.ts";

it.each([
  [0, 494_384_795_648, "0 MB free of 494 GB"],
  [812_300_000, 62_700_000_000, "812 MB free of 63 GB"],
  [4_560_000_000, 999_600_000_000, "4.6 GB free of 1 TB"],
  [1_500_000_000_000, 16_000_000_000_000, "1.5 TB free of 16 TB"],
])("describes %d of %d bytes", (free, total, text) => {
  expect(describeDiskSpace({ free, total })).toBe(text);
});
