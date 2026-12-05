import type { BrowserPush, PushSupport } from "../../application/ports";

const toBytes = (b64url: string): Uint8Array => {
  const t = b64url.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(t + "=".repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
const toText = (buf: ArrayBuffer | null): string => {
  if (!buf) return "";
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** Notifications through the browser's own Push API. On iPhone this only exists for an app added to the Home Screen (iOS 16.4+). */
export class BrowserPushClient implements BrowserPush {
  support(): PushSupport {
    const ready = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (ready) return "ok";
    const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true;
    return iOS && !standalone ? "needs-install" : "unsupported";
  }

  permission() { return "Notification" in window ? Notification.permission : "denied"; }
  requestPermission() { return Notification.requestPermission(); }

  private async registration() { return navigator.serviceWorker.ready; }

  async current() {
    const sub = await (await this.registration()).pushManager.getSubscription();
    return sub ? { endpoint: sub.endpoint } : null;
  }

  async subscribe(publicKey: string) {
    const reg = await this.registration();
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) }));
    return { endpoint: sub.endpoint, p256dh: toText(sub.getKey("p256dh")), auth: toText(sub.getKey("auth")) };
  }

  async unsubscribe() {
    const sub = await (await this.registration()).pushManager.getSubscription();
    if (!sub) return null;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    return endpoint;
  }
}
