import { createAuthClient } from "better-auth/react";

/** Talks to the origin the page was served from. */
export const authClient = createAuthClient();
