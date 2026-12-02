import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export type CallSignalType =
  | 'call:invite'
  | 'call:ringing'
  | 'call:accept'
  | 'call:reject'
  | 'call:end'
  | 'call:offer'
  | 'call:answer'
  | 'call:ice'
  | 'call:media-state';

export interface CallSignalPayload {
  type: CallSignalType;
  callId: string;
  fromId: string;
  fromName?: string;
  fromHandle?: string;
  fromAvatar?: string;
  toId: string;
  video?: boolean;
  chatId?: string;
  reason?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  camOn?: boolean;
  screenSharing?: boolean;
  muted?: boolean;
  ts: number;
}

type SignalHandler = (signal: CallSignalPayload) => void;

const wsInboxListeners = new Map<string, Set<SignalHandler>>();
const wsRoomListeners = new Map<string, Set<SignalHandler>>();
let wsRelay: WebSocket | null = null;
let wsSupportedCache: boolean | null = null;

async function checkWsRelaySupported(): Promise<boolean> {
  if (wsSupportedCache !== null) return wsSupportedCache;
  try {
    const res = await fetch('/api/health', { credentials: 'include' });
    if (!res.ok) {
      wsSupportedCache = false;
      return false;
    }
    const data = (await res.json().catch(() => ({}))) as { realtimeWs?: boolean };
    wsSupportedCache = Boolean(data.realtimeWs);
    return wsSupportedCache;
  } catch {
    wsSupportedCache = false;
    return false;
  }
}

function dispatchWsSignal(signal: CallSignalPayload): void {
  const inbox = wsInboxListeners.get(signal.toId);
  inbox?.forEach((cb) => cb(signal));
  const room = wsRoomListeners.get(signal.callId);
  room?.forEach((cb) => cb(signal));
}

function ensureCallWs(): void {
  if (typeof window === 'undefined') return;
  if (
    wsRelay &&
    (wsRelay.readyState === WebSocket.OPEN || wsRelay.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  void checkWsRelaySupported().then((supported) => {
    if (!supported) return;
    if (
      wsRelay &&
      (wsRelay.readyState === WebSocket.OPEN || wsRelay.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    try {
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRelay = ws;
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as {
            type?: string;
            signal?: CallSignalPayload;
          };
          if (parsed.type === 'call_signal' && parsed.signal) {
            dispatchWsSignal(parsed.signal);
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        wsRelay = null;
        if (wsInboxListeners.size > 0 || wsRoomListeners.size > 0) {
          window.setTimeout(() => ensureCallWs(), 2000);
        }
      };
    } catch {
      // ignore
    }
  });
}

function sendViaWs(signal: CallSignalPayload): void {
  ensureCallWs();
  if (wsRelay && wsRelay.readyState === WebSocket.OPEN) {
    try {
      wsRelay.send(JSON.stringify({ type: 'call_signal', signal }));
    } catch {
      // ignore
    }
  }
}

async function publishToSupabaseChannel(
  channelName: string,
  signal: CallSignalPayload
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const existing = supabase.getChannels().find((c) => c.topic === `realtime:${channelName}`);
  if (existing && existing.state === 'joined') {
    await existing.send({
      type: 'broadcast',
      event: 'signal',
      payload: signal,
    });
    return;
  }

  const tempChannel = supabase.channel(channelName, {
    config: { broadcast: { self: false } },
  });

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = window.setTimeout(() => {
      if (supabase) void supabase.removeChannel(tempChannel);
      finish();
    }, 3000);

    tempChannel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try {
          await tempChannel.send({
            type: 'broadcast',
            event: 'signal',
            payload: signal,
          });
        } catch {
          // ignore
        } finally {
          window.clearTimeout(timer);
          window.setTimeout(() => {
            if (supabase) void supabase.removeChannel(tempChannel);
          }, 400);
          finish();
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        window.clearTimeout(timer);
        if (supabase) void supabase.removeChannel(tempChannel);
        finish();
      }
    });
  });
}

export async function sendCallSignal(
  target: { inboxUserId?: string; callId?: string },
  signal: Omit<CallSignalPayload, 'ts'>
): Promise<void> {
  const fullSignal: CallSignalPayload = {
    ...signal,
    ts: Date.now(),
  };

  sendViaWs(fullSignal);

  const tasks: Promise<void>[] = [];
  if (target.inboxUserId) {
    tasks.push(publishToSupabaseChannel(`synq-calls-inbox-${target.inboxUserId}`, fullSignal));
  }
  if (target.callId) {
    tasks.push(publishToSupabaseChannel(`synq-call-room-${target.callId}`, fullSignal));
  }
  await Promise.allSettled(tasks);
}

export function subscribeCallInbox(userId: string, onSignal: SignalHandler): () => void {
  if (!userId) return () => undefined;

  let set = wsInboxListeners.get(userId);
  if (!set) {
    set = new Set();
    wsInboxListeners.set(userId, set);
  }
  set.add(onSignal);
  ensureCallWs();

  let sbChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  if (isSupabaseConfigured && supabase) {
    sbChannel = supabase
      .channel(`synq-calls-inbox-${userId}`, {
        config: { broadcast: { self: false } },
      })
      .on('broadcast', { event: 'signal' }, (msg) => {
        const payload = msg.payload as CallSignalPayload | undefined;
        if (payload && payload.toId === userId && payload.fromId !== userId) {
          onSignal(payload);
        }
      })
      .subscribe();
  }

  return () => {
    const cur = wsInboxListeners.get(userId);
    cur?.delete(onSignal);
    if (cur && cur.size === 0) wsInboxListeners.delete(userId);
    if (sbChannel && supabase) {
      void supabase.removeChannel(sbChannel);
    }
  };
}

export function subscribeCallRoom(
  callId: string,
  currentUserId: string,
  onSignal: SignalHandler
): () => Promise<void> | void {
  if (!callId) return () => undefined;

  let set = wsRoomListeners.get(callId);
  if (!set) {
    set = new Set();
    wsRoomListeners.set(callId, set);
  }
  set.add(onSignal);
  ensureCallWs();

  let sbChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  if (isSupabaseConfigured && supabase) {
    sbChannel = supabase
      .channel(`synq-call-room-${callId}`, {
        config: { broadcast: { self: false } },
      })
      .on('broadcast', { event: 'signal' }, (msg) => {
        const payload = msg.payload as CallSignalPayload | undefined;
        if (payload && payload.callId === callId && payload.fromId !== currentUserId) {
          onSignal(payload);
        }
      })
      .subscribe();
  }

  return () => {
    const cur = wsRoomListeners.get(callId);
    cur?.delete(onSignal);
    if (cur && cur.size === 0) wsRoomListeners.delete(callId);
    if (sbChannel && supabase) {
      return supabase.removeChannel(sbChannel).then(() => undefined);
    }
    return undefined;
  };
}
