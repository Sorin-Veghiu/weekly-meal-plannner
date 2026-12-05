import { describe, expect, it } from "vitest";
import { OfflineError, SignedOutError, type BrowserPush, type PushGateway, type PushSupport } from "../src/application/ports";
import { NotificationService } from "../src/application/services";
import { HttpPushGateway } from "../src/infrastructure/http/HttpPushGateway";

class FakeBrowser implements BrowserPush {
  perm: "default" | "granted" | "denied" = "default";
  answer: "default" | "granted" | "denied" = "granted";
  sub: { endpoint: string } | null = null;
  constructor(public level: PushSupport = "ok") {}
  support() { return this.level; }
  permission() { return this.perm; }
  async requestPermission() { this.perm = this.answer; return this.perm; }
  async current() { return this.sub; }
  async subscribe(key: string) { this.sub = { endpoint: `https://web.push.apple.com/${key}` }; return { ...this.sub, p256dh: "p", auth: "a" }; }
  async unsubscribe() { const e = this.sub?.endpoint ?? null; this.sub = null; return e; }
}
class FakeServer implements PushGateway {
  registered: string[] = []; fail = false;
  async publicKey() { return "KEY"; }
  async register(s: { endpoint: string }) { if (this.fail) throw new OfflineError(); this.registered.push(s.endpoint); }
  async unregister(e: string) { this.registered = this.registered.filter((x) => x !== e); }
  async enabled() { return this.registered.length > 0; }
  async sendTest() { return this.registered.map(() => ({ status: 201, outcome: "sent" })); }
}

describe("NotificationService", () => {
  it("explains why a phone cannot get notifications", async () => {
    expect(await new NotificationService(new FakeBrowser("needs-install"), new FakeServer()).state()).toBe("needs-install");
    expect(await new NotificationService(new FakeBrowser("unsupported"), new FakeServer()).state()).toBe("unsupported");
    const b = new FakeBrowser(); b.perm = "denied";
    expect(await new NotificationService(b, new FakeServer()).state()).toBe("blocked");
  });

  it("turning on asks permission, subscribes with the server's key and registers the phone", async () => {
    const b = new FakeBrowser(), s = new FakeServer(), n = new NotificationService(b, s);
    expect(await n.state()).toBe("off");
    expect(await n.enable()).toBe("on");
    expect(s.registered).toEqual(["https://web.push.apple.com/KEY"]);
    expect(await n.state()).toBe("on");
  });

  it("stays off when permission is refused, and says blocked when refused for good", async () => {
    const b = new FakeBrowser(), s = new FakeServer(), n = new NotificationService(b, s);
    b.answer = "default";
    expect(await n.enable()).toBe("off");
    b.answer = "denied";
    expect(await n.enable()).toBe("blocked");
    expect(s.registered).toEqual([]);
  });

  it("does not claim to be on when the server could not be told", async () => {
    const b = new FakeBrowser(), s = new FakeServer(), n = new NotificationService(b, s);
    s.fail = true;
    await expect(n.enable()).rejects.toBeInstanceOf(OfflineError);
  });

  it("turning off unsubscribes the phone and tells the server, even if the server is unreachable", async () => {
    const b = new FakeBrowser(), s = new FakeServer(), n = new NotificationService(b, s);
    await n.enable();
    expect(await n.disable()).toBe("off");
    expect(s.registered).toEqual([]);
    await n.enable();
    s.unregister = async () => { throw new OfflineError(); };
    expect(await n.disable()).toBe("off");
  });
});

describe("HttpPushGateway", () => {
  const reply = (status: number, body: unknown = {}, type: ResponseType = "basic") =>
    (async () => Object.defineProperty(new Response(JSON.stringify(body), { status }), "type", { value: type })) as unknown as typeof fetch;

  it("reads the key and status, and registers with the keys nested as the server expects", async () => {
    let sent: { url: string; body: string } | undefined;
    const g = new HttpPushGateway((async (url: string, init: RequestInit) => { sent = { url, body: String(init.body) }; return new Response(JSON.stringify({ enabled: true, publicKey: "K" })); }) as unknown as typeof fetch);
    expect(await g.publicKey()).toBe("K");
    expect(await g.enabled()).toBe(true);
    await g.register({ endpoint: "https://e", p256dh: "p", auth: "a" });
    expect(sent!.url).toBe("/api/push/subscribe");
    expect(JSON.parse(sent!.body)).toEqual({ endpoint: "https://e", keys: { p256dh: "p", auth: "a" } });
  });

  it("tells signed out from offline from a server refusal", async () => {
    await expect(new HttpPushGateway(reply(401)).enabled()).rejects.toBeInstanceOf(SignedOutError);
    await expect(new HttpPushGateway(reply(200, {}, "opaqueredirect")).enabled()).rejects.toBeInstanceOf(SignedOutError);
    await expect(new HttpPushGateway((async () => { throw new Error("net"); }) as typeof fetch).enabled()).rejects.toBeInstanceOf(OfflineError);
    await expect(new HttpPushGateway(reply(400, { error: "invalid_push_endpoint" })).register({ endpoint: "x", p256dh: "p", auth: "a" })).rejects.toThrow("push_400");
  });
});

describe("test notification", () => {
  it("re-registers this phone, then asks the server to send", async () => {
    const server = new FakeServer(); const b = new FakeBrowser();
    const n = new NotificationService(b, server);
    await n.enable();
    expect(await n.test()).toBe("sent");
    server.sendTest = async () => [{ status: 403, outcome: "failed" }];
    expect(await n.test()).toBe("failed");
    server.sendTest = async () => [];
    expect(await n.test()).toBe("none");
  });
});
