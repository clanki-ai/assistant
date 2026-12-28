import { expect, it } from "vite-plus/test";

import { describeAgent, describeUnit } from "./service-files.ts";

const options = {
  command: ["/home/a b/$x/50%/node", "/home/a b/launcher.mjs"],
  log: '/data/50%/"<mine>& b.log',
};

it("keeps paths with special characters whole for systemd", () => {
  const unit = describeUnit(options);
  expect(unit).toContain('ExecStart="/home/a b/$$x/50%%/node" "/home/a b/launcher.mjs"\n');
  expect(unit).toContain('StandardOutput=append:/data/50%%/"<mine>& b.log\n');
});

it("keeps paths with special characters whole for launchd", () => {
  const agent = describeAgent("ai.clanki.server", options);
  expect(agent).toContain(
    "<string>/home/a b/$x/50%/node</string><string>/home/a b/launcher.mjs</string>",
  );
  expect(agent).toContain('<string>/data/50%/"&lt;mine&gt;&amp; b.log</string>');
});
