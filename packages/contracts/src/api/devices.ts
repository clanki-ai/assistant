import { z } from "zod";

/** An IP address or a name without a dot, which other devices cannot open over HTTPS. */
const LOCAL_NAME = /^(?:[\d.]+|\[.*\]|[^.]+\.?|.+\.localhost\.?)$/;

/** Where phones find this Clanki, as an origin. People may leave out the `https://`. */
export const phoneAddressSchema = z
  .string()
  .trim()
  .max(300)
  .transform((text) => (text.includes("://") ? text : `https://${text}`))
  .transform((text, context) => {
    const url = URL.parse(text);
    if (url?.protocol !== "https:" || LOCAL_NAME.test(url.hostname)) {
      context.addIssue({
        code: "custom",
        message: "Enter an address that starts with https://, such as https://mac.example.ts.net",
      });
      return z.NEVER;
    }
    return url.origin;
  });

/** `port` is what `tailscale serve` has to lead to. */
export const phoneAccessSchema = z.object({ address: z.string().nullable(), port: z.number() });
export const savePhoneAddressSchema = z.object({ address: phoneAddressSchema.nullable() });

export const deviceSchema = z.object({
  id: z.string(),
  kind: z.enum(["desktop", "browser", "app"]),
  device: z.string().nullable(),
  createdAt: z.coerce.date(),
  lastUsedAt: z.coerce.date(),
  isCurrent: z.boolean(),
});
export type Device = z.infer<typeof deviceSchema>;

export const pairingLinkSchema = z.object({
  id: z.string(),
  href: z.string(),
  expiresAt: z.coerce.date(),
});
