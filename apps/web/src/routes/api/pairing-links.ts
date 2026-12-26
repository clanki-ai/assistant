import { createFileRoute } from "@tanstack/react-router";

import { runDesktopApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createOneTimeLink, PAIRING_LINK_LIFETIME_MINUTES } from "#/lib/auth/links.ts";
import { getPhoneAddress } from "#/lib/auth/phone-address.ts";
import { AppError } from "@clanki/contracts/errors";
import { getDb } from "@clanki/db";

export const Route = createFileRoute("/api/pairing-links")({
  server: {
    handlers: {
      /** A link for a phone. Never has the address of the request, which a phone cannot open. */
      POST: ({ request }) =>
        runDesktopApiHandler(request, async () => {
          const address = getPhoneAddress();
          if (address === null) {
            throw new AppError("Enter the address for phones first", "no_phone_address", 409);
          }
          return apiSuccess(
            await createOneTimeLink(getDb(), address, PAIRING_LINK_LIFETIME_MINUTES),
          );
        }),
    },
  },
});
