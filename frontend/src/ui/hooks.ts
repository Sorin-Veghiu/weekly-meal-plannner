import { useCallback, useEffect, useRef, useState } from "react";
import { SLOTS } from "../domain/MealPlan";

export type Route =
  | { name: "recipes" } | { name: "plan" } | { name: "shop" } | { name: "settings" } | { name: "import" } | { name: "ingredients" }
  | { name: "recipe"; id: string; slot?: number }
  | { name: "cook"; id: string; slot?: number };

export function parseRoute(hash: string): Route {
  const [path, query] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  const raw = query ? new URLSearchParams(query).get("slot") : null;
  const n = raw === null ? NaN : Number(raw);
  const d = Number.isInteger(n) && n >= 0 && n < SLOTS ? n : undefined;
  switch (parts[0]) {
    case "recipe": return parts[1] ? { name: "recipe", id: parts[1], slot: d } : { name: "recipes" };
    case "cook": return parts[1] ? { name: "cook", id: parts[1], slot: d } : { name: "recipes" };
    case "plan": return { name: "plan" };
    case "shop": return { name: "shop" };
    case "settings": return { name: "settings" };
    case "import": return { name: "import" };
    case "ingredients": return { name: "ingredients" };
    default: return { name: "recipes" };
  }
}

export function routeHref(r: Route): string {
  const q = "slot" in r && r.slot !== undefined ? `?slot=${r.slot}` : "";
  switch (r.name) {
    case "recipe": return `#/recipe/${r.id}${q}`;
    case "cook": return `#/cook/${r.id}${q}`;
    case "recipes": return "#/";
    default: return `#/${r.name}`;
  }
}

/** Hash routing: works on any static host (GitHub Pages) and keeps the iOS back-swipe working. */
export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => { setRoute(parseRoute(location.hash)); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const go = useCallback((r: Route) => { location.hash = routeHref(r); }, []);
  return [route, go];
}

/** Countdown that keeps correct time even if the phone throttles the tab. */
export function useCountdown(onDone: () => void) {
  const [endAt, setEndAt] = useState<number | null>(null);
  const [pausedLeft, setPausedLeft] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (endAt === null) return;
    const id = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= endAt) { setEndAt(null); setPausedLeft(0); done.current(); }
    }, 250);
    return () => clearInterval(id);
  }, [endAt]);

  const left = endAt !== null ? Math.max(0, endAt - now) : pausedLeft;
  return {
    leftMs: left,
    running: endAt !== null,
    start: (minutes: number) => { setPausedLeft(null); setNow(Date.now()); setEndAt(Date.now() + minutes * 60_000); },
    pause: () => { if (endAt !== null) { setPausedLeft(Math.max(0, endAt - Date.now())); setEndAt(null); } },
    resume: () => { if (pausedLeft) { setNow(Date.now()); setEndAt(Date.now() + pausedLeft); setPausedLeft(null); } },
    reset: () => { setEndAt(null); setPausedLeft(null); }
  };
}

export function formatMs(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Keep the screen on while cooking (supported on iOS 16.4+ home-screen apps). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const acquire = async () => { try { lock = await navigator.wakeLock.request("screen"); } catch { /* not allowed */ } };
    void acquire();
    const onVis = () => { if (document.visibilityState === "visible") void acquire(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); void lock?.release(); };
  }, [active]);
}

export function beep() {
  try {
    navigator.vibrate?.([300, 150, 300, 150, 300]);
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.4, 0.8].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.25);
    });
  } catch { /* audio not available */ }
}

export function useToast(): [string, (msg: string) => void] {
  const [msg, setMsg] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const show = useCallback((m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(""), 1800);
  }, []);
  return [msg, show];
}
