import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Authenticator, Identity } from "../ports";

export interface AccessJwtOptions {
  /** e.g. myteam.cloudflareaccess.com */
  teamDomain: string;
  /** the Access application's AUD tag */
  audience: string;
  /** where to get Cloudflare's public keys; injectable so tests need no network */
  keys?: JWTVerifyGetKey;
}

/**
 * Checks the signed token Cloudflare Access puts on every request it lets through.
 * Access is the login page; this class is the second lock: even if someone reaches the Worker
 * without passing Access (for example through an unprotected address), no valid token means no data.
 */
export class AccessJwtAuthenticator implements Authenticator {
  private readonly issuer: string;
  private readonly keys: JWTVerifyGetKey;

  constructor(private readonly opts: AccessJwtOptions) {
    this.issuer = `https://${opts.teamDomain}`;
    this.keys = opts.keys ?? createRemoteJWKSet(new URL(`${this.issuer}/cdn-cgi/access/certs`));
  }

  async authenticate(req: Request): Promise<Identity | null> {
    const token = req.headers.get("Cf-Access-Jwt-Assertion");
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuer,
        audience: this.opts.audience,
        algorithms: ["RS256"]
      });
      const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
      return email ? { email } : null;
    } catch {
      return null;
    }
  }
}
