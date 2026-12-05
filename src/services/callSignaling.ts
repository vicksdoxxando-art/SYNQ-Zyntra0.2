import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { getAuthToken } from '@/services/cloudSync';

function buildSignalHeaders(includeJson = false): HeadersInit {
  const headers: Record<string, string> = { 'X-Requested-With': 'SYNQ-App' };
  if (includeJson) headers['Content-Type'] = 'application/json';
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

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
  signalId?: string;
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

interface ChannelEntry {
  name: string;
  channel: RealtimeChannel;
  ready: Promise<void>;
  status: 'joining' | 'joined' | 'closed';
  refs: number;
}

const wsInboxListeners = new Map<string, Set<SignalHandler>>();
const wsRoomListeners = new Map<string, Set<SignalHandler>>();
const persistentChannels = new Map<string, ChannelEntry>();
const seenSignals = new Map<string, number>();

let wsRelay: WebSocket | null = null;
let wsSupportedCache: boolean | null = null;

function makeSignalId(): string {
  return `sig-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isDuplicateSignal(signal: CallSignalPayload): boolean {
  const now = Date.now();
  if (seenSignals.size > 400) {
    for (const [key, exp] of seenSignals.entries()) {
      if (exp <= now) seenSignals.delete(key);
    }
  }
  const key =
    signal.signalId ||
    `${signal.type}:${signal.callId}:${signal.fromId}:${signal.ts}:${signal.candidate?.candidate?.slice(0, 24) || signal.sdp?.type || ''}`;
  const exp = seenSignals.get(key);
  if (exp && exp > now) return true;
  seenSignals.set(key, now + 15_000);
  return false;
}

function dispatchToListeners(
  listeners: Set<SignalHandler> | undefined,
  signal: CallSignalPayload
): void {
  if (!listeners || listeners.size === 0) return;
  if (isDuplicateSignal(signal)) return;
  listeners.forEach((cb) => cb(signal));
}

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
  const room = wsRoomListeners.get(signal.callId);
  if ((inbox && inbox.size > 0) || (room && room.size > 0)) {
    if (isDuplicateSignal(signal)) return;
    inbox?.forEach((cb) => cb(signal));
    room?.forEach((cb) => cb(signal));
  }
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

function getOrCreatePersistentChannel(
  channelName: string,
  onBroadcast?: (payload: CallSignalPayload) => void
): ChannelEntry | null {
  if (!isSupabaseConfigured || !supabase) return null;
  const existing = persistentChannels.get(channelName);
  if (existing && existing.status !== 'closed') {
    existing.refs += 1;
    if (onBroadcast) {
      existing.channel.on('broadcast', { event: 'signal' }, (msg) => {
        const payload = msg.payload as CallSignalPayload | undefined;
        if (payload) onBroadcast(payload);
      });
    }
    return existing;
  }

  const ch = supabase.channel(channelName, {
    config: { broadcast: { self: false, ack: false } },
  });

  if (onBroadcast) {
    ch.on('broadcast', { event: 'signal' }, (msg) => {
      const payload = msg.payload as CallSignalPayload | undefined;
      if (payload) onBroadcast(payload);
    });
  }

  let resolveReady!: () => void;
  const ready = new Promise<void>((res) => {
    resolveReady = res;
  });

  const entry: ChannelEntry = {
    name: channelName,
    channel: ch,
    ready,
    status: 'joining',
    refs: 1,
  };
  persistentChannels.set(channelName, entry);

  const timeout = window.setTimeout(() => {
    resolveReady();
  }, 2500);

  ch.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      entry.status = 'joined';
      window.clearTimeout(timeout);
      resolveReady();
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      window.clearTimeout(timeout);
      if (status === 'CLOSED') entry.status = 'closed';
      resolveReady();
    }
  });

  return entry;
}

function releasePersistentChannel(channelName: string): Promise<void> {
  const entry = persistentChannels.get(channelName);
  if (!entry) return Promise.resolve();
  entry.refs = Math.max(0, entry.refs - 1);
  if (entry.refs === 0) {
    entry.status = 'closed';
    persistentChannels.delete(channelName);
    if (supabase) {
      return supabase.removeChannel(entry.channel).then(() => undefined);
    }
  }
  return Promise.resolve();
}

async function publishToSupabaseChannel(
  channelName: string,
  signal: CallSignalPayload
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const active = persistentChannels.get(channelName);
  if (active && active.status !== 'closed') {
    await active.ready;
    if (active.status === 'joined') {
      await active.channel.send({
        type: 'broadcast',
        event: 'signal',
        payload: signal,
      });
      return;
    }
  }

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
          }, 450);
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

export async function waitForCallRoomReady(callId: string): Promise<void> {
  const entry = persistentChannels.get(`synq-call-room-${callId}`);
  if (entry) {
    await entry.ready;
  }
}

async function postSignalToHttpMailbox(
  inboxUserId: string | undefined,
  signal: CallSignalPayload
): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await fetch('/api/calls/signal', {
      method: 'POST',
      credentials: 'include',
      headers: buildSignalHeaders(true),
      body: JSON.stringify({
        signal: {
          ...signal,
          toUserId: inboxUserId || signal.toId,
        },
      }),
    });
  } catch {
    // non-fatal fallback
  }
}

export async function sendCallSignal(
  target: { inboxUserId?: string; callId?: string },
  signal: Omit<CallSignalPayload, 'ts' | 'signalId'>
): Promise<void> {
  const fullSignal: CallSignalPayload = {
    ...signal,
    signalId: makeSignalId(),
    ts: Date.now(),
  };

  sendViaWs(fullSignal);

  const tasks: Promise<void>[] = [
    postSignalToHttpMailbox(target.inboxUserId, fullSignal),
  ];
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

  const channelName = `synq-calls-inbox-${userId}`;
  getOrCreatePersistentChannel(channelName, (payload) => {
    if (payload && payload.toId === userId && payload.fromId !== userId) {
      dispatchToListeners(wsInboxListeners.get(userId), payload);
    }
  });

  // HTTP mailbox polling fallback (fixes PC <-> Mobile signaling when WS/Broadcast sleeps)
  let stopped = false;
  let lastSince = Date.now() - 12_000;
  const pollInbox = async () => {
    if (stopped || typeof window === 'undefined') return;
    try {
      const res = await fetch(
        `/api/calls/signal?userId=${encodeURIComponent(userId)}&since=${lastSince}`,
        {
          credentials: 'include',
          headers: buildSignalHeaders(false),
        }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        signals?: Array<{ ts: number; signal: CallSignalPayload }>;
      };
      for (const item of data.signals ?? []) {
        if (item.ts >= lastSince) lastSince = Math.max(lastSince, item.ts - 500);
        const payload = item.signal;
        if (payload && payload.toId === userId && payload.fromId !== userId) {
          dispatchToListeners(wsInboxListeners.get(userId), payload);
        }
      }
    } catch {
      // ignore transient network errors
    }
  };
  const onWake = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    ensureCallWs();
    void pollInbox();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
  }
  void pollInbox();
  const inboxTimer = window.setInterval(() => {
    void pollInbox();
  }, 1100);

  return () => {
    stopped = true;
    window.clearInterval(inboxTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    }
    const cur = wsInboxListeners.get(userId);
    cur?.delete(onSignal);
    if (cur && cur.size === 0) wsInboxListeners.delete(userId);
    void releasePersistentChannel(channelName);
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

  const channelName = `synq-call-room-${callId}`;
  getOrCreatePersistentChannel(channelName, (payload) => {
    if (payload && payload.callId === callId && payload.fromId !== currentUserId) {
      dispatchToListeners(wsRoomListeners.get(callId), payload);
    }
  });

  // HTTP room mailbox polling for reliable SDP/ICE exchange across mobile & desktop
  let stopped = false;
  let lastSince = Date.now() - 15_000;
  const pollRoom = async () => {
    if (stopped || typeof window === 'undefined') return;
    try {
      const res = await fetch(
        `/api/calls/signal?callId=${encodeURIComponent(callId)}&since=${lastSince}`,
        {
          credentials: 'include',
          headers: buildSignalHeaders(false),
        }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        signals?: Array<{ ts: number; signal: CallSignalPayload }>;
      };
      for (const item of data.signals ?? []) {
        if (item.ts >= lastSince) lastSince = Math.max(lastSince, item.ts - 500);
        const payload = item.signal;
        if (payload && payload.callId === callId && payload.fromId !== currentUserId) {
          dispatchToListeners(wsRoomListeners.get(callId), payload);
        }
      }
    } catch {
      // ignore
    }
  };
  const onWake = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    ensureCallWs();
    void pollRoom();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
  }
  void pollRoom();
  const roomTimer = window.setInterval(() => {
    void pollRoom();
  }, 650);

  return () => {
    stopped = true;
    window.clearInterval(roomTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    }
    const cur = wsRoomListeners.get(callId);
    cur?.delete(onSignal);
    if (cur && cur.size === 0) wsRoomListeners.delete(callId);
    return releasePersistentChannel(channelName);
  };
}
