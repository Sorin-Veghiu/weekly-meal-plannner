export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** e.g. myteam.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN: string;
  /** the Access application's "Application Audience (AUD) Tag" */
  ACCESS_AUD: string;
  /** "development" only in .dev.vars — turns login off for local work */
  ENVIRONMENT?: string;
}
