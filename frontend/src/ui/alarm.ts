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

/**
 * Safari's Audio Session API: "playback" lets the alarm sound even when the iPhone's silent switch is on
 * (like a music app). Notifications from the system still follow the silent switch; no web app can change that.
 */
function loudSession(): void {
  try {
    const n = navigator as Navigator & { audioSession?: { type: string } };
    if (n.audioSession) n.audioSession.type = "playback";
  } catch { /* older iOS */ }
}

let out: AudioNode | null = null;
/** Everything goes through a compressor and a gain, so the beeps are as loud as the speaker allows without crackling. */
function output(c: AudioContext): AudioNode {
  if (out) return out;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -6; comp.knee.value = 0; comp.ratio.value = 12; comp.attack.value = 0.002; comp.release.value = 0.1;
  const gain = c.createGain();
  gain.gain.value = 1.6;
  comp.connect(gain); gain.connect(c.destination);
  out = comp;
  return out;
}

/** Call from a tap: unlocks sound and asks once for permission to show a notification. */
export function prepareAlarm(): void {
  loudSession();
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

/** One burst: four sharp two-tone beeps, the pattern of a kitchen alarm clock. */
function chime(): void {
  const c = audio();
  if (c) {
    loudSession();
    void c.resume().catch(() => undefined);
    const dest = output(c);
    for (let i = 0; i < 4; i++) {
      const t0 = c.currentTime + i * 0.22;
      // a square wave sounds much louder than a sine at the same level, and a second tone an octave and a half up cuts through kitchen noise
      for (const [freq, type, level] of [[1046, "square", 0.35], [1568, "triangle", 0.5]] as const) {
        const o = c.createOscillator(), g = c.createGain();
        o.type = type; o.frequency.value = freq;
        o.connect(g); g.connect(dest);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(level, t0 + 0.01);
        g.gain.setValueAtTime(level, t0 + 0.14);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
        o.start(t0); o.stop(t0 + 0.18);
      }
    }
  }
  try { navigator.vibrate?.([300, 100, 300, 100, 300, 100, 300]); } catch { /* not supported (iOS) */ }
}

/** Ring until `stopRinging` (or a minute and a half), so it is hard to miss with floury hands. */
export function startRinging(): void {
  stopRinging();
  chime();
  ringing = setInterval(chime, 1300);
  stopAt = setTimeout(stopRinging, 90_000);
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
