export function serverEnvironment(port: number) {
  return {
    // Only the window's address. Blank counts as set, so `.env` cannot widen it.
    HOST: "127.0.0.1",
    PORT: String(port),
    PUBLIC_URL: getOrigin(port),
    PORTLESS_URL: "",
    TRUSTED_ORIGINS: "",
    TRUST_PROXY: "",
  };
}

export function getOrigin(port: number): string {
  return `http://127.0.0.1:${port}`;
}
