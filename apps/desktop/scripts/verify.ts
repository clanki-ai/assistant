import assert from "node:assert/strict";

import { createAccount, launchAgain, launchDesktop, post } from "./harness.ts";

/**
 * Proves that the built desktop app works, from an empty data directory: create the account, add an
 * entity and a row, see them in the window. Also checks what the window must refuse, and that the
 * app takes its server along when it quits. With `--visible`, the window appears on the screen.
 */
const visible = process.argv.includes("--visible");
const { app, page, home, screenshot } = await launchDesktop({ visible });
const messages: string[] = [];
app.on("console", (message) => messages.push(message.text()));

try {
  const origin = new URL(page.url()).origin;
  console.info(`Started at ${origin} (stored in ${home})`);
  const screenshots = [await screenshot("1-empty")];

  await createAccount(page);
  await post(page, "/api/entities", {
    name: "parcel",
    columns: [
      { name: "sender", type: "text" },
      { name: "status", type: "text" },
    ],
  });
  await post(page, "/api/entities/parcel/rows", {
    rows: [{ sender: "Bookshop", status: "Out for delivery" }],
  });

  await page.goto(`${origin}/entities`);
  await page.getByRole("link", { name: /parcel/ }).click();
  await page.getByRole("cell", { name: "Out for delivery" }).waitFor();
  screenshots.push(await screenshot("2-row"));

  await checkRestrictions(origin);

  assert.deepEqual(await getVisibility(), [visible]);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide());
  launchAgain(home, visible);
  assert.deepEqual(await getVisibility(), [visible], "a second launch shows the window it has");

  await app.close();
  await assert.rejects(fetch(origin), "the server stops with the app");
  console.info(["Everything works. Screenshots:", ...screenshots].join("\n"));
} catch (error) {
  await screenshot("failed").catch(() => undefined);
  await app.close();
  console.error(messages.join("\n"));
  console.error(`Failed. See ${home} for logs and screenshots.`);
  throw error;
}

/** One entry per window. */
function getVisibility(): Promise<boolean[]> {
  return app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((window) => window.isVisible()),
  );
}

/** Acts as a script that untrusted text managed to run in the page. */
async function checkRestrictions(origin: string): Promise<void> {
  if (visible) {
    await app.evaluate(({ shell }) => {
      shell.openExternal = (url) => Promise.resolve(console.info(`Not opened: ${url}`));
    });
  }
  const found = await page.evaluate(async () => {
    const policyViolations: string[] = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      policyViolations.push(event.effectiveDirective);
    });
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- it has to run in the page
    const isRefused = (attempt: Promise<unknown>) =>
      attempt.then(
        () => false,
        () => true,
      );
    const image = new Image();
    image.src = "https://www.google.com/favicon.ico";

    return {
      hasNode: "require" in window || "process" in window || "electron" in window,
      requestRefused: await isRefused(fetch("https://example.com/", { mode: "no-cors" })),
      imageRefused: await isRefused(image.decode()),
      microphoneRefused: await isRefused(navigator.mediaDevices.getUserMedia({ audio: true })),
      notifications: Notification.permission,
      popup: window.open("https://example.com/popup") !== null,
      programPopup: window.open("file:///etc/hosts") !== null,
      policyViolations: policyViolations.toSorted(),
    };
  });
  assert.deepEqual(found, {
    hasNode: false,
    requestRefused: true,
    imageRefused: true,
    microphoneRefused: true,
    notifications: "denied",
    popup: false,
    programPopup: false,
    policyViolations: ["connect-src", "img-src"],
  });

  await page.evaluate(() => window.location.assign("https://example.com/navigation"));
  await waitForMessage("Blocked navigation to https://example.com/navigation");
  await page.waitForTimeout(500);
  assert.ok(await page.getByRole("cell", { name: "Out for delivery" }).isVisible());
  assert.equal(new URL(page.url()).origin, origin, "the page stays on the app's address");

  await waitForMessage("Not opened: https://example.com/popup");
  assert.equal(app.windows().length, 1, "no window was added");
  assert.ok(!messages.some((text) => text.includes("opened: file:")), "only web links leave");
}

async function waitForMessage(text: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!messages.some((message) => message.includes(text))) {
    assert.ok(Date.now() < deadline, `Expected the app to report: ${text}`);
    await page.waitForTimeout(50);
  }
}
