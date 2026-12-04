import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/700.css";
import "@fontsource/outfit/800.css";
import "./ui/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import type { PersistentDocumentStore } from "./application/ports";
import { compose } from "./composition";
import { seedBundle } from "./infrastructure/seed/seedBundle";
import { IndexedDbDocumentStore } from "./infrastructure/storage/IndexedDbDocumentStore";
import { MemoryDocumentStore } from "./infrastructure/storage/MemoryDocumentStore";
import { App } from "./ui/App";
import { AppProvider } from "./ui/AppContext";

async function openStore(): Promise<PersistentDocumentStore> {
  try {
    return await IndexedDbDocumentStore.open();
  } catch (e) {
    console.warn("IndexedDB unavailable, data will not persist", e);
    return new MemoryDocumentStore();
  }
}

async function boot() {
  registerSW({
    immediate: true,
    // A browser only looks for a new version when a page loads. A home-screen app is suspended and resumed instead,
    // so ask whenever the app comes back to the front, and now and then while it stays open.
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => { void registration.update().catch(() => undefined); };
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
      setInterval(check, 30 * 60_000);
    }
  });
  // Ask the browser not to evict our data (helps on iOS home-screen apps).
  void navigator.storage?.persist?.();
  const services = await compose({ seed: seedBundle, store: await openStore() });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AppProvider services={services}><App /></AppProvider>
    </StrictMode>
  );
}

boot().catch((e) => {
  document.getElementById("root")!.innerHTML = `<p style="padding:16px">Error: ${String(e?.message ?? e).replace(/</g, "&lt;")}</p>`;
});
