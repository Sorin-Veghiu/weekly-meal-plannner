/**
 * The timer's sound and notification.
 * iOS keeps audio silent unless it is started from a tap, so `prepareAlarm` runs when the timer is
 * started (a tap) and the same audio context is reused when the time is up.
 */
let ctx: AudioContext | null = null;
let ringing: ReturnType<typeof setInterval> | null = null;
let stopAt: ReturnType<typeof setTimeout> | null = null;

function audio(): AudioContext | null {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    ctx ??= new Ctx();
    return ctx;
  } catch { return null; }
}

/** Call from a tap: unlocks sound and asks once for permission to show a notification. */
export function prepareAlarm(): void {
  const c = audio();
  if (c) {
    void c.resume().catch(() => undefined);
    try { // a silent blip counts as "played from a tap"
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, 22050);
      src.connect(c.destination);
      src.start(0);
    } catch { /* ignore */ }
  }
  try { if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission(); } catch { /* ignore */ }
}

function chime(): void {
  const c = audio();
  if (c) {
    void c.resume().catch(() => undefined);
    [0, 0.35, 0.7].forEach((at, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "sine"; o.frequency.value = i === 2 ? 1175 : 880;
      o.connect(g); g.connect(c.destination);
      const t0 = c.currentTime + at;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
      o.start(t0); o.stop(t0 + 0.32);
    });
  }
  try { navigator.vibrate?.([250, 120, 250, 120, 250]); } catch { /* not supported (iOS) */ }
}

/** Ring every couple of seconds until `stopRinging` (or 45 s), so it is hard to miss with floury hands. */
export function startRinging(): void {
  stopRinging();
  chime();
  ringing = setInterval(chime, 2200);
  stopAt = setTimeout(stopRinging, 45_000);
}

export function stopRinging(): void {
  if (ringing) clearInterval(ringing);
  if (stopAt) clearTimeout(stopAt);
  ringing = null; stopAt = null;
}

/** A system notification, only when the app is not on screen (and the person allowed it). */
export async function notifyTimerDone(title: string, body: string): Promise<void> {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted" || document.visibilityState === "visible") return;
    const reg = await navigator.serviceWorker?.getRegistration();
    const options = { body, tag: "timer", icon: "/icons/icon-192.png", requireInteraction: true } as NotificationOptions;
    if (reg) await reg.showNotification(title, options); else new Notification(title, options);
  } catch { /* notifications not available */ }
}
