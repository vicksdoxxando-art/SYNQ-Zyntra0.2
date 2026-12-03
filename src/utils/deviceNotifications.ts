import { APP_LOGO } from '@/store';

export type DevicePermissionState = NotificationPermission | 'unsupported';

let sharedAudioCtx: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

export function unlockNotificationAudio(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
}

export function isDeviceNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getDeviceNotificationPermission(): DevicePermissionState {
  if (!isDeviceNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestDeviceNotificationPermission(): Promise<DevicePermissionState> {
  if (!isDeviceNotificationSupported()) return 'unsupported';
  unlockNotificationAudio();
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function playNotificationChime(vibrate = true): void {
  if (vibrate && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(55);
    } catch {
      // ignore unsupported vibration
    }
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.055, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  } catch {
    // ignore Web Audio block prior to user gesture
  }
}

export function startIncomingCallRingtone(options?: { soundEnabled?: boolean }): () => void {
  const soundEnabled = options?.soundEnabled !== false;
  let stopped = false;

  const triggerRingBurst = () => {
    if (stopped) return;

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([320, 140, 320, 1100]);
      } catch {
        // ignore unsupported vibration
      }
    }

    if (!soundEnabled) return;
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const pulses = [0, 0.36];
      pulses.forEach((offset) => {
        const start = now + offset;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();

        osc1.type = 'sine';
        osc2.type = 'triangle';
        osc1.frequency.setValueAtTime(659.25, start); // E5
        osc2.frequency.setValueAtTime(830.61, start); // G#5

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.085, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.075, start + 0.22);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);

        osc1.start(start);
        osc2.start(start);
        osc1.stop(start + 0.32);
        osc2.stop(start + 0.32);
      });
    } catch {
      // ignore Web Audio block prior to user interaction
    }
  };

  triggerRingBurst();
  const timer = window.setInterval(triggerRingBurst, 2100);

  return () => {
    stopped = true;
    window.clearInterval(timer);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(0);
      } catch {
        // ignore
      }
    }
  };
}

export async function showDeviceNotification(opts: {
  title: string;
  body: string;
  tag?: string;
  icon?: string;
  requireInteraction?: boolean;
  silent?: boolean;
  onClick?: () => void;
}): Promise<void> {
  if (!isDeviceNotificationSupported() || Notification.permission !== 'granted') return;

  const icon = opts.icon || '/pwa-192x192.png' || APP_LOGO;
  const notifOptions: NotificationOptions = {
    body: opts.body,
    icon,
    badge: '/pwa-192x192.png',
    tag: opts.tag,
    requireInteraction: Boolean(opts.requireInteraction),
    silent: Boolean(opts.silent),
  };

  try {
    const n = new Notification(opts.title, notifOptions);
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      n.close();
      opts.onClick?.();
    };
    return;
  } catch {
    // Mobile Chrome & iOS PWA require ServiceWorkerRegistration.showNotification
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(opts.title, notifOptions);
      }
    }
  } catch {
    // ignore notification errors if blocked by OS/browser
  }
}
