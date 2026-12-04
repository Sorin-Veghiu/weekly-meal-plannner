import type { Authenticator, Identity } from "../ports";

/** Local development only: trusts an X-Dev-User header. Built solely when ENVIRONMENT=development. */
export class DevAuthenticator implements Authenticator {
  async authenticate(req: Request): Promise<Identity | null> {
    const email = req.headers.get("X-Dev-User")?.trim().toLowerCase();
    return email ? { email } : null;
  }
}
