import { getAuthEnv, getAuthOrigin } from "#/lib/auth/config.ts";

function allowedReturnOriginRules() {
  const raw = getAuthEnv().allowedReturnOriginSuffixes;
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function normalizeOrigin(origin: string) {
  return origin.replace(/\/$/, "");
}

export function isAllowedReturnOrigin(origin: string) {
  const normalized = normalizeOrigin(origin);

  try {
    const url = new URL(normalized);
    if (url.pathname !== "/" || url.search || url.hash) {
      return false;
    }

    if (normalized === getAuthOrigin()) {
      return true;
    }

    if (url.protocol === "http:" && url.hostname === "localhost") {
      return true;
    }

    if (url.protocol !== "https:") {
      return false;
    }

    return allowedReturnOriginRules().some((rule) => {
      if (rule.startsWith("https://") || rule.startsWith("http://")) {
        return normalizeOrigin(rule) === normalized;
      }

      if (rule.startsWith(".")) {
        return url.hostname === rule.slice(1) || url.hostname.endsWith(rule);
      }

      return url.hostname === rule;
    });
  } catch {
    return false;
  }
}

export function parseReturnOrigin(value: string | null, fallback: string) {
  if (!value) return fallback;
  const normalized = normalizeOrigin(value);
  return isAllowedReturnOrigin(normalized) ? normalized : fallback;
}
