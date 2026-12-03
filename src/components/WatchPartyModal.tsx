import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Link2,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  canModerateCinema,
  getAccounts,
  getSessionIp,
  getWatchParty,
  isGhostUser,
  saveWatchParty,
  scanWatchPartyContent,
  triggerSentinelaShutdown,
  type AuthUser,
  type SentinelaAlert,
  type SentinelaParticipant,
  type WatchPartyState,
} from '@/store';
import { Avatar } from '@/components/Avatar';
import { formatDuration } from '@/utils/format';
import { cloudFetchWatchParty, subscribeWatchParty } from '@/services/cloudSync';

interface WatchPartyModalProps {
  open: boolean;
  roomId: string;
  roomTitle: string;
  initialVideoUrl?: string;
  isPublicRoom?: boolean;
  user: AuthUser;
  participants: { id: string; name: string; handle?: string; avatar?: string; sessionIp?: string }[];
  onSentinelaTriggered?: () => void;
  onClose: () => void;
}

function extractYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.replace('/', '').split('/')[0] || null;
    }
    if (parsed.hostname.includes('youtube.com')) {
      if (parsed.pathname.startsWith('/shorts/')) {
        return parsed.pathname.split('/')[2] || null;
      }
      if (parsed.pathname.startsWith('/embed/')) {
        return parsed.pathname.split('/')[2] || null;
      }
      return parsed.searchParams.get('v');
    }
    return null;
  } catch {
    return null;
  }
}

function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith('/') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  );
}

function mergePartyMessages(
  prevMsgs: WatchPartyState['messages'],
  nextMsgs: WatchPartyState['messages']
): WatchPartyState['messages'] {
  const map = new Map<string, WatchPartyState['messages'][number]>();
  for (const m of prevMsgs || []) map.set(m.id, m);
  for (const m of nextMsgs || []) map.set(m.id, m);
  return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
}

export function WatchPartyModal({
  open,
  roomId,
  roomTitle,
  initialVideoUrl,
  isPublicRoom,
  user,
  participants,
  onSentinelaTriggered,
  onClose,
}: WatchPartyModalProps) {
  const [party, setParty] = useState<WatchPartyState>(() => getWatchParty(roomId));
  const [urlInput, setUrlInput] = useState('');
  const [chatText, setChatText] = useState('');
  const [muted, setMuted] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [permissionNotice, setPermissionNotice] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const ytIframeRef = useRef<HTMLIFrameElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const suppressRemoteSyncRef = useRef(false);
  const partyRef = useRef<WatchPartyState>(party);
  partyRef.current = party;

  // Público: apenas Fundador, Devs e Moderadores podem alterar o link e controles de reprodução.
  // Privado (DM ou Grupo): qualquer participante da conversa privada pode alterar.
  const isPublicCinema =
    isPublicRoom ??
    (roomId === 'cinema' || roomId === 'thread-official' || roomId.startsWith('synq-'));
  const isDevOrMod = canModerateCinema(user);
  const canControlMedia = !isPublicCinema || isDevOrMod;

  const buildForensicParticipants = (): SentinelaParticipant[] => {
    const accounts = getAccounts();
    const map = new Map<string, SentinelaParticipant>();

    map.set(user.id, {
      uid: user.id,
      name: user.name,
      handle: user.handle,
      sessionIp: getSessionIp(),
    });

    for (const p of participants) {
      const acct = accounts.find((a) => a.id === p.id);
      map.set(p.id, {
        uid: p.id,
        name: p.name,
        handle: p.handle || acct?.handle || `@${p.name.toLowerCase().replace(/\s+/g, '')}`,
        sessionIp: p.sessionIp || acct?.lastSessionIp || getSessionIp(),
      });
    }
    return Array.from(map.values());
  };

  const executeSentinelaKillSwitch = (params: {
    offendingLink: string;
    trigger: SentinelaAlert['detectedTrigger'];
    reason: string;
  }) => {
    const forensicPeers = buildForensicParticipants();
    const ownerEntry: SentinelaParticipant = party.ownerId
      ? forensicPeers.find((p) => p.uid === party.ownerId) ?? {
          uid: party.ownerId,
          name: party.ownerName || user.name,
          handle: party.ownerHandle || user.handle,
          sessionIp: user.lastSessionIp || getSessionIp(),
        }
      : {
          uid: user.id,
          name: user.name,
          handle: user.handle,
          sessionIp: getSessionIp(),
        };

    const uploaderEntry: SentinelaParticipant = {
      uid: user.id,
      name: user.name,
      handle: user.handle,
      sessionIp: getSessionIp(),
    };

    const alert = triggerSentinelaShutdown({
      roomId,
      roomTitle,
      offendingLink: params.offendingLink,
      detectedTrigger: params.trigger,
      reason: params.reason,
      roomOwner: ownerEntry,
      uploader: uploaderEntry,
      participants: forensicPeers,
    });

    setParty({
      ...party,
      videoUrl: '',
      playing: false,
      currentTime: 0,
      roomShutdown: true,
      shutdownAlertId: alert.id,
      updatedAt: Date.now(),
    });
    setUrlInput('');
    onSentinelaTriggered?.();
  };

  useEffect(() => {
    if (!open) return;
    setPermissionNotice('');
    const loaded = getWatchParty(roomId);
    if (!loaded.ownerId) {
      loaded.ownerId = user.id;
      loaded.ownerName = user.name;
      loaded.ownerHandle = user.handle;
    }

    if (initialVideoUrl && isSafeMediaUrl(initialVideoUrl) && canControlMedia) {
      const scan = scanWatchPartyContent(`${initialVideoUrl} ${roomTitle}`);
      if (!scan.safe) {
        triggerSentinelaShutdown({
          roomId,
          roomTitle,
          offendingLink: initialVideoUrl,
          detectedTrigger: 'link',
          reason: scan.reason || 'CRITICAL_CSAM signature detected.',
          roomOwner: {
            uid: loaded.ownerId || user.id,
            name: loaded.ownerName || user.name,
            handle: loaded.ownerHandle || user.handle,
            sessionIp: getSessionIp(),
          },
          uploader: {
            uid: user.id,
            name: user.name,
            handle: user.handle,
            sessionIp: getSessionIp(),
          },
          participants: buildForensicParticipants(),
        });
        setParty(getWatchParty(roomId));
        setUrlInput('');
        onSentinelaTriggered?.();
        return;
      }
      loaded.videoUrl = initialVideoUrl;
      saveWatchParty(loaded);
    }

    setParty(loaded);
    setUrlInput(loaded.videoUrl);

    void cloudFetchWatchParty(roomId).then((remote) => {
      if (!remote) return;
      setParty((prev) => {
        if (remote.updatedAt <= prev.updatedAt && prev.videoUrl) return prev;
        return {
          ...remote,
          messages: mergePartyMessages(prev.messages, remote.messages),
        };
      });
      if (remote.videoUrl) setUrlInput(remote.videoUrl);
    });
  }, [open, roomId, initialVideoUrl]);

  useEffect(() => {
    if (!open || isGhostUser(user)) return;

    const applySyncedState = (synced: WatchPartyState) => {
      const prev = partyRef.current;
      if (synced.updatedAt < prev.updatedAt) return;

      const videoChanged = synced.videoUrl !== prev.videoUrl;
      const merged: WatchPartyState = {
        ...synced,
        messages: mergePartyMessages(prev.messages, synced.messages),
      };

      setParty(merged);
      try {
        localStorage.setItem(`synq_v4_watch_party_${roomId}`, JSON.stringify(merged));
      } catch {
        // ignore
      }

      if (videoChanged) {
        setUrlInput(synced.videoUrl || '');
        setCurrentTime(synced.currentTime || 0);
      }

      // YouTube sync via postMessage API
      if (extractYouTubeId(synced.videoUrl) && ytIframeRef.current?.contentWindow) {
        try {
          ytIframeRef.current.contentWindow.postMessage(
            JSON.stringify({
              event: 'command',
              func: synced.playing ? 'playVideo' : 'pauseVideo',
              args: [],
            }),
            '*'
          );
        } catch {
          // ignore
        }
      }

      // Direct HTML5 <video> sync
      if (videoRef.current && !synced.roomShutdown) {
        suppressRemoteSyncRef.current = true;
        if (Math.abs(videoRef.current.currentTime - synced.currentTime) > 1.2) {
          try {
            videoRef.current.currentTime = synced.currentTime;
            setCurrentTime(synced.currentTime);
          } catch {
            // ignore before metadata
          }
        }
        if (synced.playing && videoRef.current.paused) {
          void videoRef.current.play().catch(() => {});
        } else if (!synced.playing && !videoRef.current.paused) {
          videoRef.current.pause();
        }
        window.setTimeout(() => {
          suppressRemoteSyncRef.current = false;
        }, 300);
      }
    };

    const unsubscribeCloud = subscribeWatchParty(roomId, applySyncedState);

    const handleStorage = (e: StorageEvent) => {
      if (e.key && e.key.endsWith(roomId) && e.newValue) {
        try {
          applySyncedState(JSON.parse(e.newValue) as WatchPartyState);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      unsubscribeCloud();
      window.removeEventListener('storage', handleStorage);
    };
  }, [open, roomId]);

  const ytId = useMemo(() => extractYouTubeId(party.videoUrl), [party.videoUrl]);

  if (!open) return null;

  if (isGhostUser(user)) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 px-5 backdrop-blur-md">
        <div className="w-full max-w-sm rounded-3xl bg-[#131317] p-6 text-center shadow-2xl hairline">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-surface-2 text-text-2 hairline">
            <Lock size={24} />
          </div>
          <h3 className="mt-4 text-base font-bold text-white">Cinema bloqueado no Ghost ID</h3>
          <p className="mt-2 text-xs leading-relaxed text-text-2">
            Assistir filmes e vídeos juntos no Cinema / Watch Party é exclusivo para contas cadastradas. Crie uma conta gratuita para desbloquear.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-5 w-full rounded-full bg-white py-2.5 text-xs font-semibold text-black"
          >
            Entendi
          </button>
        </div>
      </div>
    );
  }

  const updateParty = (patch: Partial<WatchPartyState>) => {
    const next: WatchPartyState = {
      ...partyRef.current,
      ...patch,
      updatedAt: Date.now(),
    };
    setParty(next);
    saveWatchParty(next);
  };

  const togglePlay = () => {
    if (party.roomShutdown) return;
    if (!canControlMedia) {
      setPermissionNotice('No Cinema Público, apenas Devs e Moderadores controlam o vídeo.');
      return;
    }
    const nextPlaying = !party.playing;
    if (ytId && ytIframeRef.current?.contentWindow) {
      try {
        ytIframeRef.current.contentWindow.postMessage(
          JSON.stringify({
            event: 'command',
            func: nextPlaying ? 'playVideo' : 'pauseVideo',
            args: [],
          }),
          '*'
        );
      } catch {
        // ignore
      }
    }
    if (videoRef.current) {
      suppressRemoteSyncRef.current = true;
      if (nextPlaying) void videoRef.current.play().catch(() => {});
      else videoRef.current.pause();
      window.setTimeout(() => {
        suppressRemoteSyncRef.current = false;
      }, 250);
    }
    updateParty({
      playing: nextPlaying,
      currentTime: videoRef.current?.currentTime ?? currentTime,
    });
  };

  const applyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (party.roomShutdown) return;
    if (!canControlMedia) {
      setPermissionNotice('Somente Devs e Moderadores podem alterar o link do Cinema Público.');
      return;
    }
    const trimmed = urlInput.trim();
    const scan = scanWatchPartyContent(`${trimmed} ${roomTitle}`);
    if (!scan.safe) {
      executeSentinelaKillSwitch({
        offendingLink: trimmed,
        trigger: 'link',
        reason: scan.reason || 'CRITICAL_CSAM signature detected in stream URL.',
      });
      return;
    }

    if (!isSafeMediaUrl(trimmed)) return;
    setPermissionNotice('');
    setCurrentTime(0);
    updateParty({
      videoUrl: trimmed,
      uploaderId: user.id,
      uploaderName: user.name,
      uploaderHandle: user.handle,
      playing: true,
      currentTime: 0,
    });
  };

  const onLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || party.roomShutdown) return;
    if (!canControlMedia) {
      setPermissionNotice('Somente Devs e Moderadores podem carregar vídeos no Cinema Público.');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    const scan = scanWatchPartyContent(file.name);
    if (!scan.safe) {
      executeSentinelaKillSwitch({
        offendingLink: `local-file://${file.name}`,
        trigger: 'title',
        reason: scan.reason || 'CRITICAL_CSAM signature detected in local video filename.',
      });
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    setUrlInput(file.name);
    updateParty({
      videoUrl: blobUrl,
      title: file.name,
      uploaderId: user.id,
      uploaderName: user.name,
      uploaderHandle: user.handle,
      playing: true,
      currentTime: 0,
    });
  };

  const sendMessage = () => {
    if (party.roomShutdown || !chatText.trim()) return;
    const scan = scanWatchPartyContent(chatText);
    if (!scan.safe) {
      executeSentinelaKillSwitch({
        offendingLink: party.videoUrl || `chat://${chatText.trim().slice(0, 60)}`,
        trigger: 'chat',
        reason: scan.reason || 'CRITICAL_CSAM signature detected in Watch Party chat.',
      });
      setChatText('');
      return;
    }

    updateParty({
      messages: [
        ...partyRef.current.messages,
        {
          id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          sender: user.handle,
          text: chatText.trim(),
          createdAt: Date.now(),
        },
      ],
    });
    setChatText('');
  };

  const allVoicePeers = [
    { id: user.id, name: user.name, avatar: user.avatar },
    ...participants.filter((p) => p.id !== user.id),
  ];

  // Emergency Shutdown Screen when IA Sentinela locks down the room
  if (party.roomShutdown) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 px-5">
        <div className="w-full max-w-sm space-y-4 rounded-3xl border border-down/40 bg-[#0B0B0D] p-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-down/15 text-down">
            <ShieldAlert size={28} />
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-bold uppercase tracking-wider text-down">
              CRITICAL_CSAM · IA Sentinela
            </div>
            <h2 className="text-lg font-bold text-white">Sala Encerrada Imediatamente</h2>
            <p className="text-xs leading-relaxed text-text-2">
              Esta sala Watch Party foi encerrada e o link de transmissão removido. Os metadados de segurança (UID, @usuário e dossiê de sessão) foram registrados para a administração.
            </p>
          </div>
          {party.shutdownAlertId && (
            <div className="rounded-xl bg-surface-1 px-3 py-2 font-mono text-[11px] text-text-3 hairline">
              ID do Dossiê: {party.shutdownAlertId}
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] w-full rounded-full bg-white text-xs font-semibold text-black"
          >
            Sair da Sala Cinema
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 md:p-6">
      <div className="flex h-full w-full max-w-md flex-col bg-[#0B0B0D] md:h-[90dvh] md:max-w-4xl md:overflow-hidden md:rounded-3xl md:hairline">
        <header className="flex items-center justify-between px-4 py-3 hairline-b">
          <div className="flex min-w-0 items-center gap-2">
            <Film size={17} className="shrink-0 text-up" />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">
                {isPublicCinema ? 'Cinema Público' : 'Cinema Privado'} · {roomTitle}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-up">
                <ShieldCheck size={11} className="shrink-0" />
                <span>
                  {isPublicCinema
                    ? 'Sincronizado · Controle restrito a Devs/Mods'
                    : 'Sala privada · Todos do grupo controlam'}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Sair da Watch Party"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 text-text-2 hover:text-white"
          >
            <X size={18} />
          </button>
        </header>

        {/* Tela do Cinema */}
        <div ref={screenRef} className="relative aspect-video w-full bg-black hairline-b">
          {!party.videoUrl ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
              <Film size={26} className="text-text-3" />
              <p className="text-xs font-medium text-text-2">Nenhum vídeo carregado ainda</p>
              <p className="text-[11px] text-text-3">
                {canControlMedia
                  ? 'Cole um link abaixo ou escolha um vídeo para assistir sincronizado.'
                  : 'Aguardando um Dev ou Moderador iniciar o filme na sala pública.'}
              </p>
            </div>
          ) : ytId ? (
            <iframe
              key={ytId}
              ref={ytIframeRef}
              src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=${party.playing ? 1 : 0}&enablejsapi=1&rel=0&playsinline=1`}
              title="Reprodutor Watch Party"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="h-full w-full border-0"
            />
          ) : (
            <video
              key={party.videoUrl}
              ref={videoRef}
              src={party.videoUrl}
              playsInline
              muted={muted}
              onTimeUpdate={() => setCurrentTime(videoRef.current?.currentTime ?? 0)}
              onLoadedMetadata={() => {
                const vid = videoRef.current;
                const dur = vid?.duration ?? 0;
                setDuration(dur);
                if (vid && partyRef.current.currentTime > 1) {
                  try {
                    vid.currentTime = partyRef.current.currentTime;
                  } catch {
                    // ignore
                  }
                }
                if (vid && partyRef.current.playing && vid.paused) {
                  void vid.play().catch(() => {});
                }
                const scan = scanWatchPartyContent(`${party.title} ${party.videoUrl}`);
                if (!scan.safe) {
                  executeSentinelaKillSwitch({
                    offendingLink: party.videoUrl,
                    trigger: 'frame',
                    reason: scan.reason || 'Assinatura CRITICAL_CSAM detectada nos metadados do vídeo.',
                  });
                }
              }}
              onPlay={() => {
                if (!suppressRemoteSyncRef.current && canControlMedia && !partyRef.current.playing) {
                  updateParty({ playing: true, currentTime: videoRef.current?.currentTime ?? currentTime });
                }
              }}
              onPause={() => {
                if (!suppressRemoteSyncRef.current && canControlMedia && partyRef.current.playing) {
                  updateParty({ playing: false, currentTime: videoRef.current?.currentTime ?? currentTime });
                }
              }}
              className="h-full w-full object-contain"
            />
          )}

          {/* Avatares do Canal de Voz */}
          <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2">
            {allVoicePeers.slice(0, 4).map((peer, idx) => (
              <div key={peer.id} className="rounded-full bg-black/60 p-0.5 backdrop-blur-sm">
                <Avatar
                  name={peer.name}
                  src={peer.avatar}
                  size={28}
                  ring
                  speaking={idx === 0 ? micOn : false}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Barra de Controle Sincronizada */}
        {party.videoUrl && (
          <div className="space-y-2 bg-surface-1 px-4 py-2.5 hairline-b">
            <div className="flex items-center gap-3">
              {canControlMedia && (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={party.playing ? 'Pausar para todos' : 'Reproduzir para todos'}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-black"
                >
                  {party.playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" className="ml-0.5" />}
                </button>
              )}

              {!ytId ? (
                <>
                  <div
                    onClick={(e) => {
                      if (!canControlMedia || !videoRef.current || !duration) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                      const nextTime = pct * duration;
                      videoRef.current.currentTime = nextTime;
                      setCurrentTime(nextTime);
                      updateParty({ currentTime: nextTime });
                    }}
                    className={`h-2 flex-1 overflow-hidden rounded-full bg-surface-3 ${
                      canControlMedia ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <div
                      className="h-full bg-up transition-[width] duration-150"
                      style={{ width: `${duration ? (currentTime / duration) * 100 : 0}%` }}
                    />
                  </div>

                  <span className="font-mono text-[11px] tabular-nums text-text-2">
                    {formatDuration(currentTime)} / {formatDuration(duration)}
                  </span>

                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? 'Ativar áudio do vídeo' : 'Silenciar vídeo'}
                    className="text-text-2 hover:text-white"
                  >
                    {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
                  </button>
                </>
              ) : (
                <span className="flex-1 text-xs text-text-2">
                  {party.playing ? 'Reproduzindo ao vivo para todos' : 'Pausado para todos'}
                </span>
              )}

              <button
                type="button"
                onClick={() => {
                  void screenRef.current?.requestFullscreen?.().catch(() => {});
                }}
                aria-label="Tela cheia"
                className="text-text-2 hover:text-white"
              >
                <Maximize2 size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Carregador de Vídeo / URL (bloqueado para não-moderadores no Cinema Público) */}
        <div className="space-y-2 bg-surface-1/60 px-4 py-2.5 hairline-b">
          {canControlMedia ? (
            <form onSubmit={applyUrl} className="flex items-center gap-2">
              <div className="flex flex-1 items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 hairline">
                <Link2 size={14} className="shrink-0 text-text-3" />
                <input
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Cole a URL do vídeo ou transmissão…"
                  className="w-full bg-transparent text-xs text-white outline-none placeholder:text-text-3"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-white px-3 py-2 text-xs font-semibold text-black whitespace-nowrap shrink-0"
              >
                Carregar
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                title="Carregar arquivo de vídeo local"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-white hairline hover:bg-surface-3"
              >
                <Upload size={14} />
              </button>
              <input ref={fileRef} type="file" accept="video/*" className="hidden" onChange={onLocalVideo} />
            </form>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-surface-2/70 px-3 py-2 text-[11px] text-text-2 hairline">
              <Lock size={13} className="shrink-0 text-up" />
              <span>Cinema Público · Somente Devs e Moderadores podem alterar o filme ou link.</span>
            </div>
          )}

          {permissionNotice && (
            <p className="text-[11px] text-down">{permissionNotice}</p>
          )}

          <div className="flex items-center justify-between text-xs">
            <span className="text-text-2">Canal de Voz ({allVoicePeers.length} conectado(s))</span>
            <button
              type="button"
              onClick={() => setMicOn((m) => !m)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium ${
                micOn ? 'bg-up/15 text-up' : 'bg-surface-3 text-text-3'
              }`}
            >
              {micOn ? <Mic size={12} /> : <MicOff size={12} />}
              {micOn ? 'Mic Ativo' : 'Mic Mudo'}
            </button>
          </div>
        </div>

        {/* Chat do Cinema ao Vivo */}
        <div className="thin-scroll flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
          {party.messages.length === 0 ? (
            <p className="py-8 text-center text-xs text-text-3">
              Chat do cinema ao vivo. Envie uma mensagem enquanto assistem.
            </p>
          ) : (
            party.messages.map((m) => (
              <div key={m.id} className="text-xs leading-relaxed">
                <span className="mr-2 font-semibold text-white">{m.sender}</span>
                <span className="text-text-2">{m.text}</span>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center gap-2 px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] hairline-t">
          <input
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
            placeholder="Conversar na sala do cinema…"
            className="flex-1 rounded-full bg-surface-2 px-4 py-2.5 text-xs text-white outline-none placeholder:text-text-3"
          />
          <button
            type="button"
            onClick={sendMessage}
            disabled={!chatText.trim()}
            aria-label="Enviar mensagem no cinema"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-black disabled:opacity-30"
          >
            <Send size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
