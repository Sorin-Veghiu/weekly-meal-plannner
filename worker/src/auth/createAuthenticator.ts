import type { Env } from "../env";
import type { Authenticator } from "../ports";
import { ServiceError } from "../ports";
import { AccessJwtAuthenticator } from "./AccessJwtAuthenticator";
import { DevAuthenticator } from "./DevAuthenticator";

const cache = new Map<string, Authenticator>();

const placeholder = (v: string | undefined) => !v || v.startsWith("REPLACE");

/** Picks the authenticator from configuration. Fails closed: missing Access settings means no one gets in. */
export function createAuthenticator(env: Env): Authenticator {
  if (env.ENVIRONMENT === "development") return new DevAuthenticator();
  if (placeholder(env.ACCESS_TEAM_DOMAIN) || placeholder(env.ACCESS_AUD)) {
    throw new ServiceError(503, "auth_not_configured", "Set ACCESS_TEAM_DOMAIN and ACCESS_AUD in wrangler.jsonc");
  }
  const id = `${env.ACCESS_TEAM_DOMAIN}|${env.ACCESS_AUD}`;
  let a = cache.get(id);
  if (!a) {
    // module-level cache: the isolate reuses it, so Cloudflare's keys are fetched once, not per request
    a = new AccessJwtAuthenticator({ teamDomain: env.ACCESS_TEAM_DOMAIN, audience: env.ACCESS_AUD });
    cache.set(id, a);
  }
  return a;
}
