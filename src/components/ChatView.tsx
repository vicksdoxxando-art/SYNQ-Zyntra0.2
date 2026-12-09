import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  Info,
  Lock,
  Music,
  Pause,
  Phone,
  Play,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Smile,
  Sticker,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  buildNewUser,
  canInitiateCall,
  canModerateUsers,
  canSendDirectMessage,
  canViewOnlineStatus,
  createChatThread,
  createGroupThread,
  deleteChatNote,
  getBrandName,
  OFFICIAL_AVATAR,
  prepareFile,
  upsertChatNote,
  type AuthUser,
  type ChatNote,
  type ChatThread,
  type CommunityRequest,
  type MusicTrack,
  type PreparedMedia,
} from '@/store';
import { Avatar } from '@/components/Avatar';
import { Sheet } from '@/components/Sheet';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { OfficialChannelView } from '@/components/OfficialChannelView';
import { ChatDetailsSheet } from '@/components/ChatDetailsSheet';
import { MusicPickerSheet } from '@/components/MusicPickerSheet';
import { PLATFORM_META, PlatformIcon } from '@/components/BrandIcons';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import type { ConnectionPlatform } from '@/store';
import type { ActiveCallSession } from '@/components/CallOverlay';
import type { ReportTarget } from '@/components/ReportModal';
import { ambientPlayer } from '@/utils/audio';
import { unlockCallAudioInGesture } from '@/utils/callAudio';
import {
  getDeviceNotificationPermission,
  isDeviceNotificationSupported,
  requestDeviceNotificationPermission,
  type DevicePermissionState,
} from '@/utils/deviceNotifications';
import { formatDuration, timeAgo } from '@/utils/format';
import { parseMessageWithAntiPhishing, type ParsedLinkSegment } from '@/utils/phishing';
import { sanitizeRenderText, sanitizeSingleLineInput, sanitizeTextInput } from '@/utils/sanitize';
import stickerOk from '@/assets/images/synq_sticker_ok_1796321639441.jpg';
import stickerLaugh from '@/assets/images/synq_sticker_laugh_1796321640093.jpg';
import stickerLove from '@/assets/images/synq_sticker_love_1796321639643.jpg';
import stickerShocked from '@/assets/images/synq_sticker_shocked_1796321653213.jpg';
import stickerHype from '@/assets/images/synq_sticker_hype_1796321641030.jpg';
import stickerSleepy from '@/assets/images/synq_sticker_sleepy_1796321641952.jpg';

interface ChatViewProps {
  user: AuthUser;
  accounts: AuthUser[];
  chats: ChatThread[];
  chatNotes: ChatNote[];
  requests: CommunityRequest[];
  onSendMessage: (chatId: string, text: string, media?: Awaited<ReturnType<typeof prepareFile>>) => void;
  onDeleteMessage?: (chatId: string, msgId: string) => void;
  onMarkRead: (chatId: string) => void;
  onStartCall: (call: ActiveCallSession) => void;
  onChatsChanged: () => void;
  onRequestsChanged: () => void;
  onReport: (target: ReportTarget) => void;
  onInspectAccount?: (account: AuthUser) => void;
  onThreadActiveChange?: (active: boolean, chatId?: string | null) => void;
  initialChatId?: string | null;
}

const CHAT_EMOJIS = [
  '😂', '❤️', '🔥', '😭', '💀', '✨', '👀', '🚀', '💎',
  '😎', '🥳', '🤝', '👏', '💯', '🎵', '🎮', '🍿', '⚡',
  '👑', '🤯', '🫶', '🫠', '😈', '🐸', '📈', '💰', '🫡',
  '🤌', '🫂', '🎉', '💔', '🤨', '😴', '🥵', '🥶', '🤡',
];

const CHAT_STICKERS: Array<{ id: string; label: string; dataUrl: string }> = [
  { id: 'synq-ok', label: 'Tá ok', dataUrl: stickerOk },
  { id: 'synq-laugh', label: 'Haha', dataUrl: stickerLaugh },
  { id: 'synq-love', label: 'Amei', dataUrl: stickerLove },
  { id: 'synq-shocked', label: 'Chocado', dataUrl: stickerShocked },
  { id: 'synq-hype', label: 'Hype', dataUrl: stickerHype },
  { id: 'synq-sleepy', label: 'Soninho', dataUrl: stickerSleepy },
];

function getPeerLiveActivity(
  viewer: AuthUser,
  peer: AuthUser | undefined,
  nowMs: number
): {
  kind: 'spotify' | 'game';
  platform: ConnectionPlatform;
  label: string;
} | null {
  if (!peer || !canViewOnlineStatus(viewer, peer)) return null;
  const spotifyConn = peer.connections?.find((c) => c.platform === 'spotify');
  if (spotifyConn?.connected && peer.spotifyActivity?.active && peer.spotifyActivity?.title) {
    return {
      kind: 'spotify',
      platform: 'spotify',
      label: `Ouvindo ${peer.spotifyActivity.title} — ${peer.spotifyActivity.artist}`,
    };
  }
  const activeGame = peer.connections?.find(
    (c) => c.platform !== 'spotify' && c.connected && c.playingNow && c.currentGame?.trim()
  );
  if (activeGame && activeGame.currentGame) {
    const elapsedSec = activeGame.startedAt
      ? Math.max(0, Math.floor((nowMs - activeGame.startedAt) / 1000))
      : 0;
    const meta = PLATFORM_META[activeGame.platform];
    return {
      kind: 'game',
      platform: activeGame.platform,
      label: `Jogando ${activeGame.currentGame} (${meta.label}) · ${formatDuration(elapsedSec)}`,
    };
  }
  return null;
}

export function ChatView({
  user,
  accounts,
  chats,
  chatNotes,
  requests,
  onSendMessage,
  onDeleteMessage,
  onMarkRead,
  onStartCall,
  onChatsChanged,
  onRequestsChanged,
  onReport,
  onInspectAccount,
  onThreadActiveChange,
  initialChatId = null,
}: ChatViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(initialChatId);
  const [optimisticThread, setOptimisticThread] = useState<ChatThread | null>(null);
  const [dmNotice, setDmNotice] = useState('');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<'emojis' | 'stickers'>('emojis');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [callNotice, setCallNotice] = useState('');
  const [pendingPhishingLink, setPendingPhishingLink] = useState<ParsedLinkSegment | null>(null);

  // Chat Note states
  const myNote = chatNotes.find((n) => n.userId === user.id) || null;
  const [noteComposerOpen, setNoteComposerOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteMusic, setNoteMusic] = useState<MusicTrack | undefined>(undefined);
  const [noteMusicPickerOpen, setNoteMusicPickerOpen] = useState(false);
  const [viewingNote, setViewingNote] = useState<ChatNote | null>(null);
  const [notePlaying, setNotePlaying] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fileRef = useRef<HTMLInputElement>(null);
  const stickerFileRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [notifPerm, setNotifPerm] = useState<DevicePermissionState>(() =>
    getDeviceNotificationPermission()
  );
  const [notifPromptDismissed, setNotifPromptDismissed] = useState(false);

  const activeThread =
    chats.find((c) => c.id === selectedId) ||
    (optimisticThread?.id === selectedId ? optimisticThread : null);
  const otherAccounts = (() => {
    const raw = accounts.filter((a) => a.id !== user.id && !a.suspended && !a.banned);
    const seenHandles = new Set<string>();
    const seenProfiles = new Set<string>();
    const unique: AuthUser[] = [];
    for (const acc of raw) {
      const h = (acc.handle || '').trim().toLowerCase();
      if (h && h !== '@user' && h !== '@synq') {
        if (seenHandles.has(h)) continue;
        seenHandles.add(h);
      }
      const cleanName = (acc.name || '').trim().toLowerCase();
      const avatarSig =
        acc.avatar && acc.avatar.length >= 24 && cleanName && !cleanName.startsWith('fantasma ')
          ? `${cleanName}::${acc.avatar.slice(0, 96)}::${acc.avatar.length}`
          : '';
      if (avatarSig) {
        if (seenProfiles.has(avatarSig)) continue;
        seenProfiles.add(avatarSig);
      }
      unique.push(acc);
    }
    return unique;
  })();

  useEffect(() => {
    if (initialChatId) setSelectedId(initialChatId);
  }, [initialChatId]);

  useEffect(() => {
    if (optimisticThread && chats.some((c) => c.id === optimisticThread.id)) {
      setOptimisticThread(null);
    }
  }, [chats, optimisticThread?.id]);

  useEffect(() => {
    onThreadActiveChange?.(Boolean(activeThread), activeThread?.id ?? null);
    setPickerOpen(false);
  }, [Boolean(activeThread), activeThread?.id]);

  useEffect(() => {
    return () => {
      onThreadActiveChange?.(false, null);
    };
  }, []);

  useEffect(() => {
    const handleBack = (e: Event) => {
      if (e.defaultPrevented) return;
      if (noteMusicPickerOpen) {
        e.preventDefault();
        setNoteMusicPickerOpen(false);
        return;
      }
      if (viewingNote) {
        e.preventDefault();
        setViewingNote(null);
        return;
      }
      if (noteComposerOpen) {
        e.preventDefault();
        setNoteComposerOpen(false);
        return;
      }
      if (detailsOpen) {
        e.preventDefault();
        setDetailsOpen(false);
        return;
      }
      if (newChatOpen) {
        e.preventDefault();
        setNewChatOpen(false);
        return;
      }
      if (pickerOpen) {
        e.preventDefault();
        setPickerOpen(false);
        return;
      }
      if (selectedId) {
        e.preventDefault();
        setSelectedId(null);
      }
    };
    window.addEventListener('synq:back', handleBack);
    return () => window.removeEventListener('synq:back', handleBack);
  }, [
    noteMusicPickerOpen,
    viewingNote,
    noteComposerOpen,
    detailsOpen,
    newChatOpen,
    pickerOpen,
    selectedId,
  ]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length]);

  const stopNoteAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    ambientPlayer.stop();
    setNotePlaying(false);
  };

  useEffect(() => {
    if (!viewingNote) {
      stopNoteAudio();
    }
  }, [viewingNote]);

  useEffect(() => {
    return () => stopNoteAudio();
  }, []);

  const startNoteMusic = (track: MusicTrack) => {
    stopNoteAudio();
    setNotePlaying(true);
    if (track.previewUrl) {
      if (!audioRef.current) audioRef.current = new Audio();
      const audio = audioRef.current;
      const startAt = track.startSec ?? 0;
      const endAt = startAt + (track.durationSec || 30);
      audio.src = track.previewUrl;
      audio.currentTime = startAt;
      audio.ontimeupdate = () => {
        if (audio.currentTime >= endAt) {
          audio.currentTime = startAt;
        }
      };
      audio.onended = () => {
        audio.currentTime = startAt;
        void audio.play().catch(() => setNotePlaying(false));
      };
      void audio.play().catch(() => ambientPlayer.start('bio'));
    } else {
      ambientPlayer.start('bio');
    }
  };

  const openNoteViewer = (note: ChatNote) => {
    setViewingNote(note);
    if (note.music && user.settings?.autoPlayNotesMusic !== false) {
      startNoteMusic(note.music);
    } else {
      stopNoteAudio();
    }
  };

  const toggleNoteMusic = (track: MusicTrack) => {
    if (notePlaying) {
      stopNoteAudio();
      return;
    }
    startNoteMusic(track);
  };

  const openNoteComposer = () => {
    setNoteText(myNote?.text || '');
    setNoteMusic(myNote?.music);
    setNoteComposerOpen(true);
  };

  const saveMyNote = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNote = sanitizeSingleLineInput(noteText, 80);
    if (!cleanNote && !noteMusic) return;
    upsertChatNote({
      userId: user.id,
      handle: user.handle,
      name: user.name,
      avatar: user.avatar,
      text: cleanNote,
      music: noteMusic,
      updatedAt: Date.now(),
    });
    setNoteComposerOpen(false);
    onChatsChanged();
  };

  const openThread = (chat: ChatThread) => {
    setSelectedId(chat.id);
    if (chat.unread > 0) onMarkRead(chat.id);
  };

  const submitText = () => {
    const cleanDraft = sanitizeTextInput(draft, 4000);
    if (!activeThread || !cleanDraft.trim() || activeThread.blocked) return;
    onSendMessage(activeThread.id, cleanDraft);
    setDraft('');
    setPickerOpen(false);
  };

  const sendSticker = (sticker: { id: string; label: string; dataUrl: string }) => {
    if (!activeThread || activeThread.blocked) return;
    const media: PreparedMedia = {
      kind: 'image',
      dataUrl: sticker.dataUrl,
      mimeType: 'image/jpeg',
      name: `sticker:${sticker.label}`,
    };
    onSendMessage(activeThread.id, '', media);
    setPickerOpen(false);
  };

  const onAttachCustomSticker = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeThread || activeThread.blocked) return;
    const prepared = await prepareFile(file);
    onSendMessage(activeThread.id, '', {
      ...prepared,
      name: `sticker:${prepared.name}`,
    });
    setPickerOpen(false);
    if (stickerFileRef.current) stickerFileRef.current.value = '';
  };

  const onAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeThread || activeThread.blocked) return;
    const media = await prepareFile(file);
    onSendMessage(activeThread.id, '', media);
    if (fileRef.current) fileRef.current.value = '';
  };

  const inspectChatPeer = (opts: {
    id: string;
    name: string;
    handle: string;
    avatar?: string;
    isOfficial?: boolean;
  }) => {
    if (!onInspectAccount) return;
    const normalizedHandle = opts.handle.toLowerCase();
    const found =
      accounts.find(
        (a) => a.id === opts.id || a.handle.toLowerCase() === normalizedHandle
      ) ??
      (() => {
        const fallback = buildNewUser({
          id: opts.id,
          name: opts.name,
          handle: opts.handle,
          isOfficial: opts.isOfficial,
        });
        fallback.avatar = opts.avatar;
        return fallback;
      })();
    onInspectAccount(found);
  };

  const filteredChats = chats.filter((c) => {
    const displayName = c.customNickname || c.peerName;
    return (
      displayName.toLowerCase().includes(query.toLowerCase()) ||
      c.peerHandle.toLowerCase().includes(query.toLowerCase())
    );
  });

  const activePeer =
    activeThread && !activeThread.isGroup
      ? accounts.find((a) => a.id === activeThread.peerId)
      : undefined;
  const activePeerLive = getPeerLiveActivity(user, activePeer, nowMs);

  const otherNotes = chatNotes.filter((n) => n.userId !== user.id);

  return (
    <div
      className={
        activeThread
          ? 'relative flex min-h-dvh flex-col md:grid md:h-dvh md:grid-cols-[330px_1fr] md:overflow-hidden'
          : 'relative flex min-h-dvh flex-col pb-12 md:grid md:h-dvh md:grid-cols-[330px_1fr] md:overflow-hidden md:pb-0'
      }
    >
      {/* Left Pane: Conversations List (always visible on md+, hidden on mobile when thread active) */}
      <div
        className={`${
          activeThread ? 'hidden md:flex' : 'flex'
        } min-w-0 flex-col md:h-dvh md:overflow-hidden md:border-r md:border-white/[0.08]`}
      >
        <header className="sticky top-0 z-20 shrink-0 bg-[#0B0B0D]/90 px-4 pt-3.5 pb-3 backdrop-blur-md hairline-b">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-bold tracking-tight text-white">Comunidades & DMs</h1>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#132133] whitespace-nowrap shrink-0"
            >
              <AnimatedIcon icon={Plus} size={14} className="text-[#132133]" />
              Novo Chat
            </button>
          </div>

          <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-surface-1 px-3 py-2 hairline">
            <Search size={15} className="text-text-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar canais, DMs ou grupos…"
              className="w-full bg-transparent text-sm text-text outline-none placeholder:text-text-3"
            />
          </div>

          {isDeviceNotificationSupported() && notifPerm === 'default' && !notifPromptDismissed && (
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-surface-1 px-3 py-2 text-xs hairline">
              <div className="flex min-w-0 items-center gap-2 text-text-2">
                <Bell size={14} className="shrink-0 text-up" />
                <span className="truncate">Ative alertas de mensagens e ligações</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    const nextPerm = await requestDeviceNotificationPermission();
                    setNotifPerm(nextPerm);
                  }}
                  className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-black"
                >
                  Ativar
                </button>
                <button
                  type="button"
                  onClick={() => setNotifPromptDismissed(true)}
                  aria-label="Dispensar aviso de notificações"
                  className="rounded-lg p-1 text-text-3 hover:text-white"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Instagram-Style Chat Notes Row */}
        <div className="no-scrollbar flex shrink-0 items-start gap-4 overflow-x-auto px-4 py-3.5 hairline-b">
          <div className="flex w-16 shrink-0 flex-col items-center gap-1.5">
            <div className="relative">
              <button
                type="button"
                onClick={() => (myNote ? openNoteViewer(myNote) : openNoteComposer())}
                className="flex flex-col items-center"
              >
                <div className="mb-1 flex min-h-[26px] max-w-[74px] items-center gap-1 rounded-xl bg-surface-2 px-2 py-1 text-[10px] leading-tight text-text-2 hairline">
                  {myNote?.music && <Music size={10} strokeWidth={1.5} className="shrink-0 text-up" />}
                  <span className="truncate">
                    {myNote ? myNote.text || myNote.music?.title : 'Nota…'}
                  </span>
                </div>
                <Avatar name={user.name} src={user.avatar} size={48} ring={Boolean(myNote)} />
              </button>
              <button
                type="button"
                aria-label="Editar sua nota"
                onClick={() => openNoteComposer()}
                className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#132133] ring-2 ring-[#0B0B0D]"
              >
                <Plus size={12} strokeWidth={1.5} />
              </button>
            </div>
            <span className="max-w-full truncate text-[11px] text-text-2">Sua nota</span>
          </div>

          {otherNotes.map((note) => (
            <button
              key={note.userId}
              type="button"
              onClick={() => openNoteViewer(note)}
              className="flex w-16 shrink-0 flex-col items-center gap-1.5"
            >
              <div className="flex flex-col items-center">
                <div className="mb-1 flex min-h-[26px] max-w-[74px] items-center gap-1 rounded-xl bg-surface-2 px-2 py-1 text-[10px] leading-tight text-white hairline">
                  {note.music && <Music size={10} strokeWidth={1.5} className="shrink-0 text-up" />}
                  <span className="truncate">{note.text || note.music?.title}</span>
                </div>
                <Avatar name={note.name} src={note.avatar} size={48} ring />
              </div>
              <span className="max-w-full truncate text-[11px] text-text-2">{note.name}</span>
            </button>
          ))}
        </div>

        <div className="thin-scroll flex-1 divide-y divide-white/[0.06] md:overflow-y-auto">
          {filteredChats.map((chat) => {
            const last = chat.messages[chat.messages.length - 1];
            const displayName = chat.customNickname || chat.peerName;
            const peerAcct = !chat.isGroup
              ? accounts.find((a) => a.id === chat.peerId)
              : undefined;
            const peerLive = getPeerLiveActivity(user, peerAcct, nowMs);
            const isSelected = selectedId === chat.id;

            return (
              <div
                key={chat.id}
                className={`flex items-center justify-between gap-3 px-4 py-3.5 transition ${
                  isSelected ? 'bg-surface-2/80' : 'hover:bg-surface-1/60'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openThread(chat)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openThread(chat);
                    }
                  }}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      if (!chat.isGroup || chat.isOfficial) {
                        e.stopPropagation();
                        inspectChatPeer({
                          id: peerAcct?.id || chat.peerId,
                          name: peerAcct?.name || displayName,
                          handle: peerAcct?.handle || chat.peerHandle,
                          avatar: peerAcct?.avatar || chat.peerAvatar,
                          isOfficial: chat.isOfficial,
                        });
                      }
                    }}
                    aria-label={`Ver perfil de ${displayName}`}
                    className="relative shrink-0"
                  >
                    <Avatar
                      name={displayName}
                      src={chat.isOfficial ? OFFICIAL_AVATAR : chat.peerAvatar}
                      size={48}
                      ring={chat.isOfficial}
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-text">
                          {displayName}
                        </span>
                        {(chat.isOfficial || peerAcct) && (
                          <VerifiedBadge
                            tier={chat.isOfficial ? 'platinum' : peerAcct?.badgeTier}
                            verified={chat.isOfficial || peerAcct?.verified}
                            isOfficial={chat.isOfficial}
                            size={14}
                            holderHandle={chat.peerHandle}
                          />
                        )}
                        {chat.muted && <BellOff size={12} className="shrink-0 text-text-3" />}
                      </div>
                      {last && (
                        <span className="shrink-0 text-[11px] text-text-3">{timeAgo(last.createdAt)}</span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className={`truncate text-xs ${peerLive && !last ? 'text-up' : 'text-text-2'}`}>
                        {last?.text ||
                          (last?.media
                            ? 'Anexo de mídia enviado'
                            : peerLive
                              ? peerLive.label
                              : chat.statusText)}
                      </p>
                      {chat.unread > 0 && (
                        <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white px-1.5 text-[11px] font-semibold text-black tabular-nums">
                          {chat.unread}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {filteredChats.length === 0 && (
            <div className="px-6 py-12 text-center text-xs text-text-3">
              {query.trim()
                ? `Nenhuma conversa encontrada para "${query}".`
                : 'Nenhuma conversa iniciada ainda. Toque em Novo Chat para conversar.'}
            </div>
          )}
        </div>
      </div>

      {/* Right Pane: Official Channel, Active Thread, or Desktop Empty State */}
      {activeThread?.isOfficial ? (
        <div className="thin-scroll flex min-w-0 flex-1 flex-col md:h-dvh md:overflow-y-auto">
          <OfficialChannelView
            user={user}
            requests={requests}
            onBack={() => setSelectedId(null)}
            onRequestsChanged={onRequestsChanged}
          />
        </div>
      ) : activeThread ? (
        <div className="flex min-w-0 flex-1 flex-col md:h-dvh md:overflow-hidden">
          <header className="sticky top-0 z-20 flex h-13 shrink-0 items-center justify-between bg-[#0B0B0D]/95 px-2.5 backdrop-blur-md hairline-b">
            <div className="flex min-w-0 items-center gap-2">
              <button
                onClick={() => setSelectedId(null)}
                aria-label="Voltar às mensagens"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#526B7E] hover:bg-white/5 hover:text-white md:hidden"
              >
                <AnimatedIcon icon={ArrowLeft} size={19} />
              </button>
              <div
                role={!activeThread.isGroup || activeThread.isOfficial ? 'button' : undefined}
                tabIndex={!activeThread.isGroup || activeThread.isOfficial ? 0 : undefined}
                onClick={() => {
                  if (!activeThread.isGroup || activeThread.isOfficial) {
                    inspectChatPeer({
                      id: activePeer?.id || activeThread.peerId,
                      name: activePeer?.name || activeThread.customNickname || activeThread.peerName,
                      handle: activePeer?.handle || activeThread.peerHandle,
                      avatar: activePeer?.avatar || activeThread.peerAvatar,
                      isOfficial: activeThread.isOfficial,
                    });
                  }
                }}
                onKeyDown={(e) => {
                  if (
                    (e.key === 'Enter' || e.key === ' ') &&
                    (!activeThread.isGroup || activeThread.isOfficial)
                  ) {
                    e.preventDefault();
                    inspectChatPeer({
                      id: activePeer?.id || activeThread.peerId,
                      name: activePeer?.name || activeThread.customNickname || activeThread.peerName,
                      handle: activePeer?.handle || activeThread.peerHandle,
                      avatar: activePeer?.avatar || activeThread.peerAvatar,
                      isOfficial: activeThread.isOfficial,
                    });
                  }
                }}
                className={`flex min-w-0 items-center gap-2 ${
                  !activeThread.isGroup || activeThread.isOfficial
                    ? 'cursor-pointer transition hover:opacity-85'
                    : ''
                }`}
              >
                <Avatar
                  name={activeThread.customNickname || activeThread.peerName}
                  src={activeThread.peerAvatar}
                  size={34}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-text">
                      {activeThread.customNickname || activeThread.peerName}
                    </span>
                    {activePeer && (
                      <VerifiedBadge
                        tier={activePeer.badgeTier}
                        verified={activePeer.verified}
                        isOfficial={activePeer.isOfficial}
                        size={13}
                        holderHandle={activePeer.handle}
                      />
                    )}
                    {!activeThread.isGroup && activePeer?.e2eePublicKey && (
                      <span
                        title="Criptografia de ponta a ponta (ECDH + AES-GCM) ativa"
                        className="inline-flex items-center text-up/90"
                      >
                        <Lock size={11} strokeWidth={1.5} />
                      </span>
                    )}
                    {activeThread.disappearingMode && activeThread.disappearingMode !== 'off' && (
                      <span
                        title={`Mensagens temporárias (${activeThread.disappearingMode})`}
                        className="inline-flex items-center gap-0.5 rounded bg-surface-2 px-1 py-0.5 text-[9px] font-semibold text-[#2C647E] hairline"
                      >
                        <Clock size={9} strokeWidth={1.5} />
                        {activeThread.disappearingMode}
                      </span>
                    )}
                    {activeThread.muted && <BellOff size={12} strokeWidth={1.5} className="shrink-0 text-text-3" />}
                  </div>
                  <div className="truncate text-[11px] text-text-3">
                    {activeThread.blocked
                      ? 'Bloqueado'
                      : activePeerLive
                        ? activePeerLive.label
                        : !activeThread.isGroup && activePeer && !canViewOnlineStatus(user, activePeer)
                          ? 'Status oculto pela privacidade'
                          : activeThread.statusText}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => {
                  if (activeThread.blocked) {
                    setCallNotice('Desbloqueie o contato para iniciar uma chamada.');
                    window.setTimeout(() => setCallNotice(''), 3200);
                    return;
                  }
                  const callCheck = activeThread.isGroup ? { allowed: true } : canInitiateCall(user, activePeer);
                  if (!callCheck.allowed) {
                    setCallNotice(callCheck.reason || 'Chamadas restritas por este usuário.');
                    window.setTimeout(() => setCallNotice(''), 3200);
                    return;
                  }
                  unlockCallAudioInGesture();
                  const targets = activeThread.participantIds.filter((id) => id !== user.id);
                  const primaryPeerId = activePeer?.id || targets[0] || activeThread.peerId;
                  onStartCall({
                    callId: `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    currentUserId: user.id,
                    currentUserName: user.name,
                    currentUserAvatar: user.avatar,
                    peerId: primaryPeerId,
                    peerName: activeThread.customNickname || activeThread.peerName,
                    peerAvatar: activeThread.peerAvatar,
                    video: false,
                    direction: 'outgoing',
                    chatId: activeThread.id,
                    groupPeerIds: activeThread.isGroup ? targets : undefined,
                  });
                }}
                aria-label="Iniciar chamada de voz"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#526B7E] hover:bg-white/5 hover:text-white"
              >
                <AnimatedIcon icon={Phone} size={17} />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activeThread.blocked) {
                    setCallNotice('Desbloqueie o contato para iniciar uma chamada.');
                    window.setTimeout(() => setCallNotice(''), 3200);
                    return;
                  }
                  const callCheck = activeThread.isGroup ? { allowed: true } : canInitiateCall(user, activePeer);
                  if (!callCheck.allowed) {
                    setCallNotice(callCheck.reason || 'Chamadas restritas por este usuário.');
                    window.setTimeout(() => setCallNotice(''), 3200);
                    return;
                  }
                  unlockCallAudioInGesture();
                  const targets = activeThread.participantIds.filter((id) => id !== user.id);
                  const primaryPeerId = activePeer?.id || targets[0] || activeThread.peerId;
                  onStartCall({
                    callId: `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    currentUserId: user.id,
                    currentUserName: user.name,
                    currentUserAvatar: user.avatar,
                    peerId: primaryPeerId,
                    peerName: activeThread.customNickname || activeThread.peerName,
                    peerAvatar: activeThread.peerAvatar,
                    video: true,
                    direction: 'outgoing',
                    chatId: activeThread.id,
                    groupPeerIds: activeThread.isGroup ? targets : undefined,
                  });
                }}
                aria-label="Iniciar chamada de vídeo"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#526B7E] hover:bg-white/5 hover:text-white"
              >
                <AnimatedIcon icon={Video} size={18} />
              </button>

              <button
                type="button"
                onClick={() => setDetailsOpen(true)}
                aria-label="Detalhes do chat"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#526B7E] hover:bg-white/5 hover:text-white"
              >
                <AnimatedIcon icon={Info} size={17} />
              </button>
            </div>
          </header>

          {callNotice && (
            <div className="bg-down/15 px-4 py-2 text-center text-[11px] font-medium text-down hairline-b">
              {callNotice}
            </div>
          )}

          {/* Live Activity Banner inside DM if visible */}
          {activePeerLive && !activeThread.blocked && (
            <div className="flex items-center gap-2 bg-surface-1 px-4 py-2 text-xs text-up hairline-b">
              <PlatformIcon platform={activePeerLive.platform} size={14} className="shrink-0" />
              <span className="truncate font-medium">{activePeerLive.label}</span>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
            {activeThread.messages.length === 0 && (
              <p className="py-10 text-center text-xs text-text-3">
                Nenhuma mensagem ainda. Diga olá para iniciar a conversa!
              </p>
            )}
            {activeThread.messages.map((msg) => {
              const mine = msg.senderId === user.id;
              const canDeleteMsg = Boolean(
                onDeleteMessage &&
                  (mine || activeThread.ownerId === user.id || canModerateUsers(user))
              );
              const isSticker = Boolean(msg.media?.name?.startsWith('sticker:') && !msg.text);
              return (
                <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  {isSticker && msg.media ? (
                    <div className="overflow-hidden rounded-2xl p-0.5">
                      <img
                        src={msg.media.dataUrl}
                        alt={msg.media.name.replace(/^sticker:/, '') || 'Figurinha'}
                        referrerPolicy="no-referrer"
                        className="h-32 w-32 rounded-2xl border border-white/10 object-cover"
                      />
                    </div>
                  ) : (
                    <div
                      className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                        mine ? 'bg-white text-black' : 'bg-surface-2 text-text hairline'
                      }`}
                    >
                      {msg.media && (
                        <div className="mb-1.5 flex items-center justify-center overflow-hidden rounded-xl bg-black">
                          {msg.media.kind === 'video' ? (
                            <video src={msg.media.dataUrl} controls playsInline className="block max-h-72 max-w-full h-auto w-auto object-contain" />
                          ) : (
                            <img src={msg.media.dataUrl} alt="Anexo de mídia" referrerPolicy="no-referrer" className="block max-h-72 max-w-full h-auto w-auto object-contain" />
                          )}
                        </div>
                      )}
                      {msg.text && (() => {
                        const cleanText = sanitizeRenderText(msg.text);
                        const segments = parseMessageWithAntiPhishing(cleanText);
                        return (
                          <div className="break-words">
                            <p className="whitespace-pre-wrap">
                              {segments.map((seg, sIdx) =>
                                seg.type === 'link' ? (
                                  <button
                                    key={`${msg.id}-lnk-${sIdx}`}
                                    type="button"
                                    onClick={() => {
                                      setPendingPhishingLink(seg);
                                    }}
                                    className={`inline-flex items-center gap-1 rounded px-1 py-0.5 text-left underline decoration-1 underline-offset-2 transition ${
                                      seg.riskLevel === 'high'
                                        ? 'bg-down/15 font-semibold text-down'
                                        : seg.riskLevel === 'caution'
                                          ? 'bg-amber-500/15 font-medium text-amber-500'
                                          : mine
                                            ? 'font-medium text-[#2C647E] hover:opacity-80'
                                            : 'font-medium text-up hover:opacity-80'
                                    }`}
                                  >
                                    {seg.riskLevel !== 'safe' && (
                                      <ShieldAlert size={11} strokeWidth={1.5} className="shrink-0" />
                                    )}
                                    <span className="break-all">{seg.value}</span>
                                  </button>
                                ) : (
                                  <span key={`${msg.id}-txt-${sIdx}`}>{seg.value}</span>
                                )
                              )}
                            </p>
                            {segments.some((s) => s.type === 'link' && s.riskLevel !== 'safe') && (
                              <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2 py-1 text-[10px] font-medium text-amber-400">
                                <ShieldAlert size={11} strokeWidth={1.5} className="shrink-0" />
                                <span>
                                  Escudo Anti-Phishing: {segments.some((s) => s.isShortener) ? 'link encurtado ou suspeito detectado' : 'link externo não verificado'}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                  <div className="mt-0.5 flex items-center gap-1.5 px-1">
                    {msg.encrypted && (
                      <span
                        title="Protegida com criptografia de ponta a ponta (E2EE)"
                        className="inline-flex items-center text-up/80"
                      >
                        <Lock size={9} />
                      </span>
                    )}
                    <span className="text-[10px] text-text-3">{timeAgo(msg.createdAt)}</span>
                    {mine && (
                      <span
                        className={`inline-flex items-center gap-0.5 text-[10px] ${
                          msg.status === 'error'
                            ? 'text-down'
                            : msg.status === 'sending'
                              ? 'text-amber-300/90'
                              : 'text-up/90'
                        }`}
                        title={
                          msg.status === 'error'
                            ? 'Falha ao enviar para a nuvem'
                            : msg.status === 'sending'
                              ? 'Enviando em tempo real…'
                              : 'Enviada'
                        }
                      >
                        {msg.status === 'error' ? (
                          <>
                            <AlertCircle size={10} />
                            <span>Falha</span>
                          </>
                        ) : msg.status === 'sending' ? (
                          <>
                            <Clock size={10} />
                            <span>Enviando…</span>
                          </>
                        ) : (
                          <Check size={10} />
                        )}
                      </span>
                    )}
                    {canDeleteMsg && (
                      <button
                        type="button"
                        onClick={() => onDeleteMessage?.(activeThread.id, msg.id)}
                        aria-label="Apagar mensagem"
                        title="Apagar mensagem"
                        className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-full text-text-3 touch-manipulation transition hover:bg-white/5 hover:text-down"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {activeThread.blocked ? (
            <div className="bg-surface-1 px-4 py-3 pb-6 text-center text-xs text-down hairline-t">
              Você bloqueou este contato. Abra Detalhes do chat para desbloquear.
            </div>
          ) : (
            <div className="sticky bottom-0 z-20 bg-[#0B0B0D]/95 backdrop-blur-md hairline-t">
              {/* Compact Emoji & Figurinhas Picker Tray */}
              {pickerOpen && (
                <div className="border-b border-white/[0.06] bg-[#111115] px-3 py-2.5">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex items-center gap-1 rounded-lg bg-surface-2 p-0.5">
                      <button
                        type="button"
                        onClick={() => setPickerTab('emojis')}
                        className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                          pickerTab === 'emojis' ? 'bg-white text-black' : 'text-text-2 hover:text-white'
                        }`}
                      >
                        <Smile size={12} />
                        Emojis
                      </button>
                      <button
                        type="button"
                        onClick={() => setPickerTab('stickers')}
                        className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                          pickerTab === 'stickers' ? 'bg-white text-black' : 'text-text-2 hover:text-white'
                        }`}
                      >
                        <Sticker size={12} />
                        Figurinhas
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPickerOpen(false)}
                      aria-label="Fechar painel de emojis e figurinhas"
                      className="text-text-3 hover:text-white"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {pickerTab === 'emojis' ? (
                    <div className="grid max-h-36 grid-cols-9 gap-1 overflow-y-auto">
                      {CHAT_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => setDraft((prev) => `${prev}${em}`)}
                          className="flex h-8 items-center justify-center rounded-lg text-lg transition hover:bg-white/10 active:scale-90"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="grid max-h-52 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-6">
                        {CHAT_STICKERS.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => sendSticker(st)}
                            className="flex flex-col items-center gap-1 rounded-xl bg-surface-2 p-1.5 transition hover:bg-surface-3 active:scale-95"
                          >
                            <img
                              src={st.dataUrl}
                              alt={st.label}
                              referrerPolicy="no-referrer"
                              className="h-16 w-16 rounded-xl object-cover"
                            />
                            <span className="text-[10px] font-medium text-text-2">{st.label}</span>
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => stickerFileRef.current?.click()}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-surface-2 py-1.5 text-[11px] font-medium text-white hover:bg-surface-3 hairline"
                      >
                        <Plus size={12} />
                        Enviar Figurinha da Galeria
                      </button>
                      <input
                        ref={stickerFileRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={onAttachCustomSticker}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Compact Bottom Input Bar */}
              <div className="flex items-center gap-1.5 px-2.5 pt-2 pb-[max(1.1rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  aria-label="Anexar foto ou vídeo"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[#526B7E] hover:text-white"
                >
                  <AnimatedIcon icon={ImageIcon} size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setPickerOpen((p) => !p)}
                  aria-label="Emojis e figurinhas"
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${
                    pickerOpen ? 'bg-white text-[#132133]' : 'bg-surface-2 text-[#526B7E] hover:text-white'
                  }`}
                >
                  <AnimatedIcon icon={Smile} size={16} />
                </button>
                <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={onAttachFile} />
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submitText()}
                  placeholder="Mensagem…"
                  className="h-9 min-w-0 flex-1 rounded-full bg-surface-2 px-3.5 text-[13px] text-text outline-none placeholder:text-text-3"
                />
                <button
                  type="button"
                  onClick={submitText}
                  disabled={!draft.trim()}
                  aria-label="Enviar mensagem"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#132133] disabled:opacity-30"
                >
                  <AnimatedIcon icon={Send} variant="send" size={15} className="text-[#132133]" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="hidden h-full flex-col items-center justify-center bg-[#0B0B0D] px-8 text-center md:flex">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-1 text-text-3 hairline">
            <Send size={24} />
          </div>
          <h2 className="mt-4 text-base font-semibold text-white">Suas Mensagens</h2>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-text-3">
            Selecione uma conversa à esquerda para enviar mensagens, figurinhas, fazer chamadas de áudio/vídeo ou compartilhar tela.
          </p>
        </div>
      )}

      {/* New DM / Group Sheet */}
      <Sheet open={newChatOpen} onClose={() => setNewChatOpen(false)} title="Iniciar Chat ou Grupo">
        <div className="space-y-4 p-4 pb-8">
          <div className="space-y-2 rounded-2xl bg-surface-2 p-3.5 hairline">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <Users size={14} />
              Criar Grupo SYNQ
            </div>
            <input
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              placeholder="Nome do grupo (ex: Galera da Noite)"
              className="w-full rounded-xl bg-surface-3 px-3 py-2 text-xs text-white outline-none placeholder:text-text-3"
            />
            {otherAccounts.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {otherAccounts.map((a) => {
                  const selected = groupMembers.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() =>
                        setGroupMembers((prev) =>
                          prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                        )
                      }
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                        selected ? 'bg-white text-black' : 'bg-surface-3 text-text-2'
                      }`}
                    >
                      {a.handle}
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                const group = createGroupThread({
                  currentUserId: user.id,
                  title: sanitizeSingleLineInput(groupTitle, 60) || 'Grupo SYNQ',
                  memberIds: groupMembers,
                });
                setGroupTitle('');
                setGroupMembers([]);
                setNewChatOpen(false);
                onChatsChanged();
                setSelectedId(group.id);
              }}
              className="w-full rounded-full bg-white py-2.5 text-xs font-semibold text-black"
            >
              Criar Sala em Grupo
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-text-2">Mensagem Direta para Contas</div>
            {dmNotice && (
              <div className="rounded-xl border border-down/30 bg-down/10 px-3 py-2 text-xs text-down">
                {dmNotice}
              </div>
            )}
            {otherAccounts.length === 0 ? (
              <p className="py-4 text-xs text-text-3">
                Nenhuma outra conta encontrada no momento.
              </p>
            ) : (
              otherAccounts.map((peer) => {
                const dmCheck = canSendDirectMessage(user, peer);
                const startDirectChat = () => {
                  if (!dmCheck.allowed) {
                    setDmNotice(
                      dmCheck.reason || `${peer.name} restringiu mensagens diretas.`
                    );
                    window.setTimeout(() => setDmNotice(''), 3500);
                    return;
                  }
                  setDmNotice('');
                  setQuery('');
                  const thread = createChatThread({ currentUserId: user.id, peer });
                  setOptimisticThread(thread);
                  setNewChatOpen(false);
                  onChatsChanged();
                  setSelectedId(thread.id);
                };
                return (
                  <div
                    key={peer.id}
                    role="button"
                    tabIndex={0}
                    onClick={startDirectChat}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        startDirectChat();
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-left hairline ${
                      dmCheck.allowed ? 'cursor-pointer hover:bg-surface-3' : 'opacity-55 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={peer.name} src={peer.avatar} size={36} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-white">{peer.name}</span>
                          <VerifiedBadge
                            tier={peer.badgeTier}
                            verified={peer.verified}
                            isOfficial={peer.isOfficial}
                            size={13}
                            holderHandle={peer.handle}
                          />
                        </div>
                        <div className="truncate text-xs text-text-3">
                          {dmCheck.allowed ? peer.handle : dmCheck.reason || 'DMs restritas'}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Sheet>

      {/* Chat Note Composer Sheet */}
      <Sheet open={noteComposerOpen} onClose={() => setNoteComposerOpen(false)} title="Deixar uma Nota">
        <form onSubmit={saveMyNote} className="space-y-4 p-4 pb-8">
          <div className="flex flex-col items-center gap-2 pt-2">
            <Avatar name={user.name} src={user.avatar} size={64} ring />
            <span className="text-xs text-text-3">{user.handle}</span>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-2">Texto da nota</label>
            <input
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              maxLength={60}
              placeholder="Compartilhe um pensamento…"
              className="w-full rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm text-white outline-none hairline"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-2">Música (trecho de 15s–30s)</span>
              {noteMusic && (
                <button
                  type="button"
                  onClick={() => setNoteMusic(undefined)}
                  className="text-xs text-down hover:underline"
                >
                  Remover
                </button>
              )}
            </div>

            {noteMusic ? (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 p-2.5 hairline">
                <div className="flex min-w-0 items-center gap-2.5">
                  <img
                    src={noteMusic.cover}
                    alt={noteMusic.title}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-white">{noteMusic.title}</div>
                    <div className="truncate text-[11px] text-text-3">
                      {noteMusic.artist} · {noteMusic.durationSec}s
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setNoteMusicPickerOpen(true)}
                  className="rounded-lg bg-surface-3 px-2.5 py-1.5 text-[11px] font-medium text-white"
                >
                  Trocar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setNoteMusicPickerOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-surface-2 py-3 text-xs font-medium text-white hairline hover:bg-surface-3"
              >
                <Music size={14} strokeWidth={1.5} className="text-up" />
                Pesquisar músicas
              </button>
            )}
          </div>

          <p className="text-center text-[11px] text-text-3">
            Sua nota de texto e música fica visível por 24h e some automaticamente.
          </p>

          <button
            type="submit"
            disabled={!noteText.trim() && !noteMusic}
            className="min-h-[44px] w-full rounded-full bg-white py-2.5 text-sm font-semibold text-black disabled:opacity-40"
          >
            Compartilhar Nota
          </button>
        </form>
      </Sheet>

      {/* View Chat Note Modal */}
      {viewingNote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 px-4 backdrop-blur-sm">
          <div className="w-full max-w-sm space-y-4 rounded-2xl bg-surface-1 p-5 hairline">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const targetId = viewingNote.userId;
                  setViewingNote(null);
                  inspectChatPeer({
                    id: targetId,
                    name: viewingNote.name,
                    handle: viewingNote.handle,
                    avatar: viewingNote.avatar,
                  });
                }}
                className="flex items-center gap-2.5 text-left transition hover:opacity-85"
              >
                <Avatar name={viewingNote.name} src={viewingNote.avatar} size={38} ring />
                <div>
                  <div className="text-sm font-semibold text-white">{viewingNote.name}</div>
                  <div className="text-xs text-text-3">
                    {viewingNote.handle} · Expira em 24h
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setViewingNote(null)}
                aria-label="Fechar nota"
                className="text-text-3 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {viewingNote.text && (
              <p className="rounded-xl bg-surface-2 p-3.5 text-sm text-white hairline">
                {sanitizeRenderText(viewingNote.text)}
              </p>
            )}

            {viewingNote.music && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 p-3 hairline">
                <div className="flex min-w-0 items-center gap-2.5">
                  <img
                    src={viewingNote.music.cover}
                    alt={viewingNote.music.title}
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 shrink-0 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-semibold text-white">
                        {viewingNote.music.title}
                      </span>
                      {notePlaying && (
                        <span className="flex h-3 shrink-0 items-end gap-[2px]" aria-hidden="true">
                          <span className="animate-eq-1 h-3 w-[2px] rounded-full bg-up" />
                          <span className="animate-eq-2 h-3 w-[2px] rounded-full bg-up" />
                          <span className="animate-eq-3 h-3 w-[2px] rounded-full bg-up" />
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-text-2">
                      {viewingNote.music.artist} · {viewingNote.music.durationSec}s
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleNoteMusic(viewingNote.music!)}
                  aria-label={notePlaying ? 'Pausar música da nota' : 'Tocar música da nota'}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-black"
                >
                  {notePlaying ? <Pause size={14} /> : <Play size={14} fill="currentColor" className="ml-0.5" />}
                </button>
              </div>
            )}

            {viewingNote.userId === user.id && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setViewingNote(null);
                    openNoteComposer();
                  }}
                  className="flex-1 rounded-full bg-white py-2 text-xs font-semibold text-black"
                >
                  Editar Nota
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteChatNote(user.id);
                    setViewingNote(null);
                    onChatsChanged();
                  }}
                  className="flex items-center justify-center gap-1 rounded-full bg-surface-2 px-4 py-2 text-xs font-medium text-down hairline hover:bg-down/15"
                >
                  <Trash2 size={13} />
                  Excluir
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <MusicPickerSheet
        open={noteMusicPickerOpen}
        onClose={() => setNoteMusicPickerOpen(false)}
        onSelect={(track) => setNoteMusic(track)}
        title="Adicionar Música à Nota"
      />

      <ChatDetailsSheet
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        chat={activeThread}
        currentUserId={user.id}
        peerPublicKey={activePeer?.e2eePublicKey}
        onChanged={onChatsChanged}
        onDeleted={() => {
          setSelectedId(null);
          onChatsChanged();
        }}
        onReport={onReport}
      />

      {/* Escudo Anti-Phishing Modal before opening external links */}
      {pendingPhishingLink?.url && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 px-5 backdrop-blur-md">
          <div className="w-full max-w-sm space-y-3 rounded-3xl bg-[#131317] p-5 shadow-2xl hairline">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  pendingPhishingLink.riskLevel === 'high'
                    ? 'bg-down/20 text-down'
                    : pendingPhishingLink.riskLevel === 'caution'
                      ? 'bg-amber-500/20 text-amber-400'
                      : 'bg-up/20 text-up'
                }`}
              >
                <ShieldAlert size={16} strokeWidth={1.5} />
              </span>
              <div>
                <div>Escudo Anti-Phishing SYNQ</div>
                <div className="text-[10px] font-medium text-text-3">
                  {pendingPhishingLink.riskLevel === 'high'
                    ? 'Link de alto risco ou mascarado'
                    : pendingPhishingLink.riskLevel === 'caution'
                      ? 'Atenção: link encurtado ou incomum'
                      : 'Confirmação antes de sair do aplicativo'}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-surface-2 px-3 py-2.5 hairline">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-text-3">
                Domínio de destino
              </div>
              <div className="mt-0.5 truncate font-mono text-xs font-bold text-white">
                {pendingPhishingLink.domain || pendingPhishingLink.url}
              </div>
              <div className="mt-1 break-all font-mono text-[10px] text-text-3">
                {pendingPhishingLink.url}
              </div>
            </div>

            {pendingPhishingLink.reasons && pendingPhishingLink.reasons.length > 0 && (
              <ul className="space-y-1 rounded-xl bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
                {pendingPhishingLink.reasons.map((r) => (
                  <li key={r}>• {r}</li>
                ))}
              </ul>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingPhishingLink(null)}
                className="liquid-glass-btn min-h-[42px] flex-1 rounded-full text-xs font-semibold text-[#FFFFFF]"
              >
                Cancelar
              </button>
              <a
                href={pendingPhishingLink.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setPendingPhishingLink(null)}
                className={`flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-full text-xs font-semibold ${
                  pendingPhishingLink.riskLevel === 'high'
                    ? 'bg-down text-white'
                    : 'bg-white text-[#132133]'
                }`}
              >
                <ExternalLink size={13} strokeWidth={1.5} />
                Abrir Link
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

