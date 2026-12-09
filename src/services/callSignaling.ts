import type { RealtimeChannel } from '@supabase/supabase-js';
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
  status: 'joining' | 'joined' | 'error' | 'closed';
  refs: number;
}

const inboxListeners = new Map<string, Set<SignalHandler>>();
const roomListeners = new Map<string, Set<SignalHandler>>();
const persistentChannels = new Map<string, ChannelEntry>();
const channelBroadcastHandlers = new Map<string, Set<(payload: CallSignalPayload) => void>>();
const seenSignals = new Map<string, number>();
const removingChannels = new WeakSet<RealtimeChannel>();

let reconnectListenerInstalled = false;

function safeRemoveChannel(ch: RealtimeChannel | null | undefined): Promise<void> {
  const client = supabase;
  if (!client || !ch || removingChannels.has(ch)) return Promise.resolve();
  removingChannels.add(ch);
  return Promise.resolve()
    .then(async () => {
      await client.removeChannel(ch).catch(() => undefined);
      try {
        (ch as unknown as { teardown?: () => void }).teardown?.();
      } catch {
        // ignore
      }
    })
    .then(() => undefined)
    .catch(() => undefined);
}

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

async function subscribeEntryChannel(entry: ChannelEntry, oldChannel?: RealtimeChannel | null): Promise<void> {
  if (!supabase) return;
  if (oldChannel) {
    await safeRemoveChannel(oldChannel);
  }
  if ((entry.status as ChannelEntry['status']) === 'closed') return;

  const leftover = supabase.getChannels().find((c) => c.topic === `realtime:${entry.name}`);
  if (leftover && (leftover.state === 'closed' || leftover.state === 'errored')) {
    await safeRemoveChannel(leftover);
  }
  if ((entry.status as ChannelEntry['status']) === 'closed') return;

  const ch = supabase.channel(entry.name, {
    config: { broadcast: { self: false, ack: false } },
  });

  ch.on('broadcast', { event: 'signal' }, (msg) => {
    const payload = msg.payload as CallSignalPayload | undefined;
    if (!payload) return;
    const handlers = channelBroadcastHandlers.get(entry.name);
    handlers?.forEach((handler) => handler(payload));
  });

  let resolveReady!: () => void;
  const ready = new Promise<void>((res) => {
    resolveReady = res;
  });

  entry.channel = ch;
  entry.ready = ready;
  entry.status = 'joining';

  const timeout = window.setTimeout(() => {
    resolveReady();
  }, 2500);

  ch.subscribe((status) => {
    if (entry.channel !== ch || entry.status === 'closed') {
      window.clearTimeout(timeout);
      resolveReady();
      return;
    }
    if (status === 'SUBSCRIBED') {
      entry.status = 'joined';
      window.clearTimeout(timeout);
      resolveReady();
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      entry.status = 'error';
      window.clearTimeout(timeout);
      resolveReady();
    } else if (status === 'CLOSED') {
      entry.status = 'error';
      window.clearTimeout(timeout);
      resolveReady();
    }
  });
}

function reconnectDroppedCallChannels(): void {
  if (!isSupabaseConfigured || !supabase) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

  for (const entry of persistentChannels.values()) {
    if (entry.status === 'closed' || entry.status === 'joining' || entry.refs <= 0) continue;
    const isLive = entry.status === 'joined' && entry.channel?.state === 'joined';
    if (!isLive) {
      const oldChannel = entry.channel;
      void subscribeEntryChannel(entry, oldChannel);
    }
  }
}

function ensureVisibilityReconnectListener(): void {
  if (reconnectListenerInstalled || typeof window === 'undefined') return;
  reconnectListenerInstalled = true;
  const onWake = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    reconnectDroppedCallChannels();
  };
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('online', onWake);
  window.addEventListener('focus', onWake);
}

function registerChannelHandler(
  channelName: string,
  onBroadcast?: (payload: CallSignalPayload) => void
): ChannelEntry | null {
  if (!isSupabaseConfigured || !supabase) return null;
  ensureVisibilityReconnectListener();

  if (onBroadcast) {
    let handlerSet = channelBroadcastHandlers.get(channelName);
    if (!handlerSet) {
      handlerSet = new Set();
      channelBroadcastHandlers.set(channelName, handlerSet);
    }
    handlerSet.add(onBroadcast);
  }

  const existing = persistentChannels.get(channelName);
  if (existing && existing.status !== 'closed') {
    existing.refs += 1;
    if (
      existing.status === 'error' ||
      existing.channel?.state === 'closed' ||
      existing.channel?.state === 'errored'
    ) {
      const oldChannel = existing.channel;
      void subscribeEntryChannel(existing, oldChannel);
    }
    return existing;
  }

  const entry: ChannelEntry = {
    name: channelName,
    channel: null as unknown as RealtimeChannel,
    ready: Promise.resolve(),
    status: 'joining',
    refs: 1,
  };
  persistentChannels.set(channelName, entry);
  void subscribeEntryChannel(entry);
  return entry;
}

function releasePersistentChannel(
  channelName: string,
  onBroadcast?: (payload: CallSignalPayload) => void
): Promise<void> {
  if (onBroadcast) {
    const handlerSet = channelBroadcastHandlers.get(channelName);
    handlerSet?.delete(onBroadcast);
    if (handlerSet && handlerSet.size === 0) {
      channelBroadcastHandlers.delete(channelName);
    }
  }

  const entry = persistentChannels.get(channelName);
  if (!entry) return Promise.resolve();
  entry.refs = Math.max(0, entry.refs - 1);
  if (entry.refs === 0) {
    entry.status = 'closed';
    persistentChannels.delete(channelName);
    channelBroadcastHandlers.delete(channelName);
    if (entry.channel) {
      return safeRemoveChannel(entry.channel);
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
    if (active.status === 'joined' && active.channel?.state === 'joined') {
      await active.channel.send({
        type: 'broadcast',
        event: 'signal',
        payload: signal,
      });
      return;
    }
  }

  const existing = supabase.getChannels().find((c) => c.topic === `realtime:${channelName}`);
  if (existing) {
    if (existing.state === 'joined') {
      await existing.send({
        type: 'broadcast',
        event: 'signal',
        payload: signal,
      });
      return;
    }
    if (existing.state === 'joining') {
      const readState = (): string => existing.state;
      const deadline = Date.now() + 1800;
      while (Date.now() < deadline && readState() === 'joining') {
        await new Promise((r) => window.setTimeout(r, 50));
      }
      if (readState() === 'joined') {
        await existing.send({
          type: 'broadcast',
          event: 'signal',
          payload: signal,
        });
        return;
      }
    }
    if (existing.state === 'closed' || existing.state === 'errored') {
      await safeRemoveChannel(existing);
    } else {
      return;
    }
  }

  const tempChannel = supabase.channel(channelName, {
    config: { broadcast: { self: false, ack: false } },
  });

  await new Promise<void>((resolve) => {
    let settled = false;
    let cleaned = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const cleanupTemp = () => {
      if (cleaned) return;
      cleaned = true;
      if (!persistentChannels.has(channelName)) {
        void safeRemoveChannel(tempChannel);
      }
    };
    const timer = window.setTimeout(() => {
      cleanupTemp();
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
          // ignore transient broadcast error
        } finally {
          window.clearTimeout(timer);
          window.setTimeout(() => {
            cleanupTemp();
          }, 450);
          finish();
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        window.clearTimeout(timer);
        cleanupTemp();
        finish();
      } else if (status === 'CLOSED') {
        cleaned = true;
        window.clearTimeout(timer);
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

export async function sendCallSignal(
  target: { inboxUserId?: string; callId?: string },
  signal: Omit<CallSignalPayload, 'ts' | 'signalId'>
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;

  const fullSignal: CallSignalPayload = {
    ...signal,
    signalId: makeSignalId(),
    ts: Date.now(),
  };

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

  let set = inboxListeners.get(userId);
  if (!set) {
    set = new Set();
    inboxListeners.set(userId, set);
  }
  set.add(onSignal);

  const channelName = `synq-calls-inbox-${userId}`;
  const broadcastHandler = (payload: CallSignalPayload) => {
    if (payload && payload.toId === userId && payload.fromId !== userId) {
      dispatchToListeners(inboxListeners.get(userId), payload);
    }
  };
  registerChannelHandler(channelName, broadcastHandler);

  return () => {
    const cur = inboxListeners.get(userId);
    cur?.delete(onSignal);
    if (cur && cur.size === 0) inboxListeners.delete(userId);
    void releasePersistentChannel(channelName, broadcastHandler);
  };
}

export function subscribeCallRoom(
  callId: string,
  currentUserId: string,
  onSignal: SignalHandler
): () => Promise<void> | void {
  if (!callId) return () => undefined;

  let set = roomListeners.get(callId);
  if (!set) {
    set = new Set();
    roomListeners.set(callId, set);
  }
  set.add(onSignal);

  const channelName = `synq-call-room-${callId}`;
  const broadcastHandler = (payload: CallSignalPayload) => {
    if (payload && payload.callId === callId && payload.fromId !== currentUserId) {
      dispatchToListeners(roomListeners.get(callId), payload);
    }
  };
  registerChannelHandler(channelName, broadcastHandler);

  return () => {
    const cur = roomListeners.get(callId);
    cur?.delete(onSignal);
    if (cur && cur.size === 0) roomListeners.delete(callId);
    return releasePersistentChannel(channelName, broadcastHandler);
  };
}
