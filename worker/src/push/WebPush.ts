/**
 * Web Push for a Worker, on Web Crypto only: payload encryption (RFC 8291, "aes128gcm") and VAPID (RFC 8292).
 * No secrets are stored here; the caller passes in the VAPID key pair.
 */
const enc = new TextEncoder();

export const b64u = {
  encode(bytes: Uint8Array): string {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(text: string): Uint8Array {
    const t = text.replace(/-/g, "+").replace(/_/g, "/");
    const s = atob(t + "=".repeat((4 - (t.length % 4)) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  }
};

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

export interface PushSubscriptionKeys { p256dh: string; auth: string; }

/** Encrypts `payload` for one subscription. `ephemeral` and `salt` are only injectable so the RFC's test vector can be checked. */
export async function encryptPayload(
  payload: Uint8Array,
  sub: PushSubscriptionKeys,
  inject?: { ephemeral?: CryptoKeyPair; salt?: Uint8Array }
): Promise<Uint8Array> {
  const uaPublic = b64u.decode(sub.p256dh);
  const authSecret = b64u.decode(sub.auth);
  const ephemeral = inject?.ephemeral ?? ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const salt = inject?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", ephemeral.publicKey)) as ArrayBuffer);

  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, ephemeral.privateKey, 256));

  const ikm = await hkdf(authSecret, secret, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  // one record: the message, then 0x02 ("last record") — messages here are far below the 4096-byte record size
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(payload, new Uint8Array([2]))));

  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, 4096);
  return concat(salt, header, new Uint8Array([asPublic.length]), asPublic, cipher);
}

export interface VapidKeys { publicKey: string; privateJwk: JsonWebKey; }

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair;
  return {
    publicKey: b64u.encode(new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer)),
    privateJwk: (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey
  };
}

/** The `Authorization` header that proves to the push service that this server sent the message. */
export async function vapidAuthorization(endpoint: string, subject: string, keys: VapidKeys, nowMs: number): Promise<string> {
  const header = b64u.encode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u.encode(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey("jwk", keys.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`)));
  return `vapid t=${header}.${claims}.${b64u.encode(sig)}, k=${keys.publicKey}`;
}

export type PushOutcome = "sent" | "gone" | "failed";

/** What the push service answered: `status` is the HTTP status (0 = no answer), `detail` its short explanation. */
export interface PushReport { outcome: PushOutcome; status: number; detail: string; }

export interface PushTarget { endpoint: string; p256dh: string; auth: string; }

/** Sends one message. "gone" means the subscription no longer exists and should be forgotten. */
export async function sendWebPush(
  target: PushTarget, message: unknown, keys: VapidKeys, subject: string, nowMs: number, fetcher: typeof fetch = fetch
): Promise<PushReport> {
  try {
    const body = await encryptPayload(enc.encode(JSON.stringify(message)), target);
    const res = await fetcher(target.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(target.endpoint, subject, keys, nowMs),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "high"
      },
      body
    });
    const detail = res.ok ? "" : (await res.text().catch(() => "")).slice(0, 200);
    if (res.status === 404 || res.status === 410) return { outcome: "gone", status: res.status, detail };
    return { outcome: res.ok ? "sent" : "failed", status: res.status, detail };
  } catch (e) {
    return { outcome: "failed", status: 0, detail: String(e instanceof Error ? e.message : e).slice(0, 200) };
  }
}
