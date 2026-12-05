import { describe, expect, it } from "vitest";
import { b64u, encryptPayload, generateVapidKeys, sendWebPush, vapidAuthorization } from "../src/push/WebPush";

describe("Web Push encryption (RFC 8291 appendix A test vector)", () => {
  it("produces exactly the message the RFC shows", async () => {
    const asPrivate = b64u.decode("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw");
    const asPublic = b64u.decode("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
    const jwk = (d: Uint8Array): JsonWebKey => ({ kty: "EC", crv: "P-256", d: b64u.encode(d), x: b64u.encode(asPublic.slice(1, 33)), y: b64u.encode(asPublic.slice(33, 65)), ext: true });
    const privateKey = await crypto.subtle.importKey("jwk", jwk(asPrivate), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    const publicKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, true, []);
    const out = await encryptPayload(
      new TextEncoder().encode("When I grow up, I want to be a watermelon"),
      { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
      { ephemeral: { privateKey, publicKey }, salt: b64u.decode("DGv6ra1nlYgDCS1FRnbzlw") }
    );
    expect(b64u.encode(out)).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    );
  });
});

describe("VAPID and sending", () => {
  it("signs a token the push service can verify with the public key", async () => {
    const keys = await generateVapidKeys();
    const header = await vapidAuthorization("https://web.push.apple.com/abc", "https://example.app", keys, 1_700_000_000_000);
    const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
    expect(k).toBe(keys.publicKey);
    const [h, c, s] = t.split(".");
    expect(JSON.parse(new TextDecoder().decode(b64u.decode(c)))).toEqual({ aud: "https://web.push.apple.com", exp: 1_700_000_000 + 12 * 3600, sub: "https://example.app" });
    const pub = await crypto.subtle.importKey("raw", b64u.decode(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, b64u.decode(s), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
  });

  it("reports sent, gone (404/410) and failed", async () => {
    const keys = await generateVapidKeys();
    const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const target = {
      endpoint: "https://web.push.apple.com/x",
      p256dh: b64u.encode(new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer)),
      auth: b64u.encode(crypto.getRandomValues(new Uint8Array(16)))
    };
    const reply = (status: number) => (async () => new Response(null, { status })) as typeof fetch;
    expect((await sendWebPush(target, { a: 1 }, keys, "https://x", 0, reply(201))).outcome).toBe("sent");
    expect((await sendWebPush(target, { a: 1 }, keys, "https://x", 0, reply(410))).outcome).toBe("gone");
    expect((await sendWebPush(target, { a: 1 }, keys, "https://x", 0, reply(404))).outcome).toBe("gone");
    expect((await sendWebPush(target, { a: 1 }, keys, "https://x", 0, reply(500))).outcome).toBe("failed");
    expect((await sendWebPush(target, { a: 1 }, keys, "https://x", 0, (async () => { throw new Error("net"); }) as typeof fetch)).outcome).toBe("failed");
  });
});
