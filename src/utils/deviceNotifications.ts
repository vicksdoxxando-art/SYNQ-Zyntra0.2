import { APP_LOGO } from '@/store';

export type DevicePermissionState = NotificationPermission | 'unsupported';

let sharedAudioCtx: AudioContext | null = null;
let sharedRingtoneAudio: HTMLAudioElement | null = null;
let ringtoneWavCache: string | null = null;

function buildRingtoneWavDataUri(): string {
  if (ringtoneWavCache) return ringtoneWavCache;
  const sampleRate = 8000;
  const durationSec = 1.6;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const inPulse1 = t >= 0 && t < 0.28;
    const inPulse2 = t >= 0.36 && t < 0.68;
    let sample = 0;
    if (inPulse1 || inPulse2) {
      const localT = inPulse1 ? t : t - 0.36;
      const env = Math.min(1, localT / 0.025) * Math.min(1, (0.28 - localT) / 0.04);
      const wave =
        0.55 * Math.sin(2 * Math.PI * 659.25 * t) +
        0.45 * Math.sin(2 * Math.PI * 830.61 * t);
      sample = wave * Math.max(0, env) * 0.48;
    }
    const int16 = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
    view.setInt16(44 + i * 2, int16, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  ringtoneWavCache = `data:audio/wav;base64,${btoa(binary)}`;
  return ringtoneWavCache;
}

function getOrCreateRingtoneAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedRingtoneAudio) {
    try {
      const aud = new Audio(buildRingtoneWavDataUri());
      aud.loop = true;
      aud.preload = 'auto';
      sharedRingtoneAudio = aud;
    } catch {
      return null;
    }
  }
  return sharedRingtoneAudio;
}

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
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  const aud = getOrCreateRingtoneAudio();
  if (aud && aud.paused) {
    try {
      aud.muted = true;
      void aud
        .play()
        .then(() => {
          aud.pause();
          aud.currentTime = 0;
          aud.muted = false;
        })
        .catch(() => {
          aud.muted = false;
        });
    } catch {
      aud.muted = false;
    }
  }
}

let audioUnlockListenersInstalled = false;

export function installNotificationAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || audioUnlockListenersInstalled) {
    return () => undefined;
  }
  audioUnlockListenersInstalled = true;
  const handleUnlock = () => {
    unlockNotificationAudio();
    if (sharedAudioCtx?.state === 'running' || sharedRingtoneAudio) {
      cleanup();
    }
  };
  const cleanup = () => {
    window.removeEventListener('pointerdown', handleUnlock);
    window.removeEventListener('touchstart', handleUnlock);
    window.removeEventListener('keydown', handleUnlock);
  };
  window.addEventListener('pointerdown', handleUnlock, { passive: true });
  window.addEventListener('touchstart', handleUnlock, { passive: true });
  window.addEventListener('keydown', handleUnlock, { passive: true });
  return cleanup;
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

  // Attempt native HTMLAudioElement loop first (more reliable on iOS/Android background wake)
  const ringAudio = soundEnabled ? getOrCreateRingtoneAudio() : null;
  let audioElementPlaying = false;
  if (ringAudio && soundEnabled) {
    try {
      ringAudio.muted = false;
      ringAudio.volume = 0.85;
      ringAudio.currentTime = 0;
      void ringAudio
        .play()
        .then(() => {
          audioElementPlaying = true;
        })
        .catch(() => {
          audioElementPlaying = false;
        });
    } catch {
      audioElementPlaying = false;
    }
  }

  const triggerRingBurst = () => {
    if (stopped) return;

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([380, 150, 380, 950]);
      } catch {
        // ignore unsupported vibration
      }
    }

    if (!soundEnabled || audioElementPlaying) return;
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
        gain.gain.exponentialRampToValueAtTime(0.09, start + 0.03);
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
    if (ringAudio) {
      try {
        ringAudio.pause();
        ringAudio.currentTime = 0;
      } catch {
        // ignore
      }
    }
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
