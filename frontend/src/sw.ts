/**
 * The app's service worker (built by vite-plugin-pwa, "injectManifest"). It does what the generated one did —
 * keeps the app available offline and updates itself — and also shows notifications sent by the server.
 * Runs in a worker, so it is type-checked separately (tsconfig.sw.json).
 */
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<string | { url: string; revision: string | null }> };

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL("index.html"), { denylist: [/^\/api/, /^\/cdn-cgi/] }));

interface PushPayload { title: string; body: string; url: string; tag: string; }

self.addEventListener("push", (event) => {
  let m: PushPayload = { title: "Weekly Meal Planner", body: "", url: "/", tag: "message" };
  try { m = { ...m, ...(event.data?.json() as Partial<PushPayload>) }; } catch { /* show the default */ }
  // iOS requires every push to show something, so always do; and an app that is open fetches the change at once
  event.waitUntil((async () => {
    for (const w of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) w.postMessage({ type: "sync" });
    await self.registration.showNotification(m.title, {
      body: m.body, tag: m.tag, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url: m.url }
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data as { url?: string } | undefined)?.url ?? "/", self.registration.scope).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const win = open[0] as WindowClient | undefined;
    if (win) { await win.focus(); await win.navigate(target).catch(() => undefined); } else await self.clients.openWindow(target);
  })());
});
