import { expect, it } from "vite-plus/test";

import { proofText } from "@clanki/contracts/connect/relay";

import { createIdentity } from "./identity.ts";

const decode = (text: string) => Buffer.from(text, "base64url");

it("proves to the relay that the server has the key of its ID", async () => {
  const { serverId, prove } = createIdentity(new Uint8Array(32).fill(7));
  const { publicKey, signature } = prove("the-nonce");
  const { subtle } = crypto;
  const key = await subtle.importKey("raw", decode(publicKey), "Ed25519", false, ["verify"]);
  const isValid = (nonce: string) =>
    subtle.verify("Ed25519", key, decode(signature), Buffer.from(proofText(nonce)));

  expect(Buffer.from(await subtle.digest("SHA-256", decode(publicKey))).toString("base64url")).toBe(
    serverId,
  );
  expect(await isValid("the-nonce")).toBe(true);
  expect(await isValid("another")).toBe(false);
});
