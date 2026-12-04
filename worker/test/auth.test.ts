import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { AccessJwtAuthenticator } from "../src/auth/AccessJwtAuthenticator";
import { createAuthenticator } from "../src/auth/createAuthenticator";
import type { Env } from "../src/env";
import { ServiceError } from "../src/ports";

const TEAM = "myteam.cloudflareaccess.com";
const AUD = "aud-tag-123";
let good: CryptoKeyPair, other: CryptoKeyPair, auth: AccessJwtAuthenticator;

const sign = (key: CryptoKey, claims: Record<string, unknown> = { email: "Ana@Example.com" }, o: { aud?: string; iss?: string; exp?: string | number } = {}) =>
  new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuedAt()
    .setIssuer(o.iss ?? `https://${TEAM}`).setAudience(o.aud ?? AUD).setExpirationTime(o.exp ?? "1h").sign(key);
const req = (token?: string) => new Request("https://app.example/api/me", { headers: token ? { "Cf-Access-Jwt-Assertion": token } : {} });

beforeAll(async () => {
  good = await generateKeyPair("RS256", { extractable: true });
  other = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(good.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  auth = new AccessJwtAuthenticator({ teamDomain: TEAM, audience: AUD, keys: createLocalJWKSet({ keys: [jwk] }) });
});

describe("AccessJwtAuthenticator", () => {
  it("accepts a valid token and lower-cases the email", async () => {
    expect(await auth.authenticate(req(await sign(good.privateKey)))).toEqual({ email: "ana@example.com" });
  });
  it("rejects a request with no token", async () => { expect(await auth.authenticate(req())).toBeNull(); });
  it("rejects garbage", async () => { expect(await auth.authenticate(req("not.a.jwt"))).toBeNull(); });
  it("rejects a token for another application (audience)", async () => {
    expect(await auth.authenticate(req(await sign(good.privateKey, undefined, { aud: "someone-else" })))).toBeNull();
  });
  it("rejects a token from another issuer", async () => {
    expect(await auth.authenticate(req(await sign(good.privateKey, undefined, { iss: "https://evil.cloudflareaccess.com" })))).toBeNull();
  });
  it("rejects an expired token", async () => {
    expect(await auth.authenticate(req(await sign(good.privateKey, undefined, { exp: Math.floor(Date.now() / 1000) - 3600 })))).toBeNull();
  });
  it("rejects a token signed with a different key", async () => {
    expect(await auth.authenticate(req(await sign(other.privateKey)))).toBeNull();
  });
  it("rejects a token without an email", async () => {
    expect(await auth.authenticate(req(await sign(good.privateKey, { sub: "x" })))).toBeNull();
  });
});

describe("createAuthenticator", () => {
  const env = (e: Partial<Env>) => e as Env;
  it("fails closed while the Access settings are still placeholders", () => {
    expect(() => createAuthenticator(env({ ACCESS_TEAM_DOMAIN: "REPLACE_ME", ACCESS_AUD: "REPLACE_ME" }))).toThrow(ServiceError);
    expect(() => createAuthenticator(env({}))).toThrow(ServiceError);
  });
  it("only trusts the dev header when ENVIRONMENT=development", async () => {
    const dev = createAuthenticator(env({ ENVIRONMENT: "development" }));
    expect(await dev.authenticate(new Request("http://x", { headers: { "X-Dev-User": "me@x.com" } }))).toEqual({ email: "me@x.com" });
    expect(() => createAuthenticator(env({ ENVIRONMENT: "production" }))).toThrow(ServiceError);
  });
});
