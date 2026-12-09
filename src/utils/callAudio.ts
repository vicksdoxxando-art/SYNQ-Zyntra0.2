// Shared call audio element manager to bypass Android WebView / iOS Safari autoplay restrictions.
// Must call unlockCallAudioInGesture() synchronously inside "Ligar" / "Atender" button clicks.

// Minimal valid silent 8kHz mono PCM WAV (~58 bytes) to prime HTMLAudioElement inside user gesture
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let persistentRemoteAudio: HTMLAudioElement | null = null;

export function getRemoteCallAudioElement(): HTMLAudioElement | null {
  if (typeof document === 'undefined') return null;
  if (persistentRemoteAudio && document.body?.contains(persistentRemoteAudio)) {
    return persistentRemoteAudio;
  }

  const el = document.createElement('audio');
  el.id = 'synq-webrtc-remote-audio';
  el.autoplay = true;
  el.setAttribute('playsinline', '');
  el.setAttribute('webkit-playsinline', '');
  el.muted = false;
  el.volume = 1;
  el.className = 'sr-only';
  el.style.position = 'fixed';
  el.style.width = '1px';
  el.style.height = '1px';
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
  document.body?.appendChild(el);
  persistentRemoteAudio = el;
  return el;
}

export function unlockCallAudioInGesture(): void {
  if (typeof window === 'undefined') return;
  const el = getRemoteCallAudioElement();
  if (!el) return;
  try {
    el.muted = false;
    el.volume = 1;
    if (!el.srcObject) {
      el.src = SILENT_WAV_DATA_URI;
      const p = el.play();
      if (p) {
        void p
          .then(() => {
            if (!el.srcObject) {
              el.pause();
              el.removeAttribute('src');
            }
          })
          .catch(() => undefined);
      }
    } else {
      void el.play().catch(() => undefined);
    }
  } catch {
    // ignore
  }
}

export async function bindAndPlayRemoteCallAudio(
  stream: MediaStream | null,
  speakerOn: boolean
): Promise<boolean> {
  const el = getRemoteCallAudioElement();
  if (!el) return false;
  if (!stream || stream.getAudioTracks().length === 0) {
    el.srcObject = null;
    return true;
  }

  try {
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.muted = !speakerOn;
    el.volume = 1;
    await el.play();
    return true;
  } catch {
    return false;
  }
}

export function clearRemoteCallAudio(): void {
  if (!persistentRemoteAudio) return;
  try {
    persistentRemoteAudio.pause();
    persistentRemoteAudio.srcObject = null;
  } catch {
    // ignore
  }
}
