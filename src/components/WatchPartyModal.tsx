import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ExternalLink,
  Film,
  Link2,
  Lock,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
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
import { sanitizeRenderText, sanitizeSingleLineInput, sanitizeTextInput } from '@/utils/sanitize';
import {
  extractYouTubeVideoId,
  registerLocalWatchPartyBlob,
  resolveWatchPartyMediaUrl,
  type WatchPartyMediaKind,
} from '@/utils/watchPartyLinks';

interface WatchPartyModalProps {
  open: boolean;
  roomId: string;
  roomTitle: string;
  initialVideoUrl?: string;
  isPublicRoom?: boolean;
  user: AuthUser;
  participants: { id: string; name: string; handle?: string; avatar?: string; sessionIp?: string }[];
  onNotifyChat?: (text: string) => void;
  onSentinelaTriggered?: () => void;
  onClose: () => void;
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
  onNotifyChat,
  onSentinelaTriggered,
  onClose,
}: WatchPartyModalProps) {
  const [party, setParty] = useState<WatchPartyState>(() => getWatchParty(roomId));
  const [urlInput, setUrlInput] = useState('');
  const [chatText, setChatText] = useState('');
  const [muted, setMuted] = useState(false);
  const [autoplayMutedHint, setAutoplayMutedHint] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [permissionNotice, setPermissionNotice] = useState('');
  const [linkError, setLinkError] = useState('');
  const [playerModeOverride, setPlayerModeOverride] = useState<'video' | 'hls' | 'embed' | null>(null);
  const [videoNotice, setVideoNotice] = useState('');
  const [chatInviteSent, setChatInviteSent] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const ytIframeRef = useRef<HTMLIFrameElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const suppressRemoteSyncRef = useRef(false);
  const localMutationAtRef = useRef(0);
  const partyRef = useRef<WatchPartyState>(party);
  partyRef.current = party;

  // Público: apenas Fundador, Devs e Moderadores podem alterar o link e controles de reprodução.
  // Privado (DM ou Grupo): qualquer participante da conversa privada pode alterar.
  const isPublicCinema =
    isPublicRoom ??
    (roomId === 'cinema' || roomId === 'thread-official' || roomId.startsWith('synq-'));
  const isDevOrMod = canModerateCinema(user);
  const canControlMedia = !isPublicCinema || isDevOrMod;

  const resolvedMedia = useMemo(() => {
    if (!party.videoUrl) return null;
    return resolveWatchPartyMediaUrl(party.videoUrl);
  }, [party.videoUrl]);

  const activeKind: WatchPartyMediaKind | null = useMemo(() => {
    if (!resolvedMedia || !resolvedMedia.ok) return null;
    if (resolvedMedia.kind === 'youtube') return 'youtube';
    if (playerModeOverride) return playerModeOverride;
    return resolvedMedia.kind;
  }, [resolvedMedia, playerModeOverride]);

  const safeYtId = resolvedMedia?.ok && resolvedMedia.kind === 'youtube' ? resolvedMedia.youtubeId : undefined;

  useEffect(() => {
    setPlayerModeOverride(null);
    setVideoNotice('');
    setAutoplayMutedHint(false);
    setDuration(0);
    setCurrentTime(0);
  }, [party.videoUrl]);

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

  const playVideoWithAutoplayRecovery = (vid: HTMLVideoElement) => {
    void vid.play().catch((err: unknown) => {
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: string }).name) : '';
      if (name === 'NotAllowedError' || !vid.muted) {
        vid.muted = true;
        setMuted(true);
        setAutoplayMutedHint(true);
        void vid.play().catch(() => {});
      }
    });
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    setPermissionNotice('');
    setLinkError('');
    setChatInviteSent(false);

    const loaded = getWatchParty(roomId);
    if (!loaded.ownerId) {
      loaded.ownerId = user.id;
      loaded.ownerName = user.name;
      loaded.ownerHandle = user.handle;
    }

    if (initialVideoUrl && canControlMedia) {
      const resolvedInit = resolveWatchPartyMediaUrl(initialVideoUrl);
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
      if (resolvedInit.ok) {
        loaded.videoUrl = resolvedInit.originalUrl;
        loaded.playing = true;
        loaded.currentTime = 0;
        loaded.updatedAt = Date.now();
        localMutationAtRef.current = loaded.updatedAt;
        saveWatchParty(loaded);
      }
    }

    setParty(loaded);
    setUrlInput(loaded.videoUrl);

    void cloudFetchWatchParty(roomId).then((remote) => {
      if (!active || !remote) return;
      setParty((prev) => {
        if (initialVideoUrl && prev.updatedAt >= remote.updatedAt && prev.videoUrl) {
          return {
            ...prev,
            messages: mergePartyMessages(prev.messages, remote.messages),
          };
        }
        if (prev.updatedAt > 0 && remote.updatedAt < prev.updatedAt && prev.videoUrl) {
          return {
            ...prev,
            messages: mergePartyMessages(prev.messages, remote.messages),
          };
        }
        return {
          ...remote,
          messages: mergePartyMessages(prev.messages, remote.messages),
        };
      });
      if (remote.videoUrl && (!initialVideoUrl || remote.updatedAt > loaded.updatedAt)) {
        setUrlInput(remote.videoUrl);
      }
    });

    return () => {
      active = false;
    };
  }, [open, roomId, initialVideoUrl]);

  useEffect(() => {
    if (!open) return;

    const applySyncedState = (synced: WatchPartyState) => {
      const prev = partyRef.current;
      // Ignore only clearly stale updates older than a recent local action (> 2.5s ago)
      const recentlyEditedLocally = Date.now() - localMutationAtRef.current < 1500;
      if (recentlyEditedLocally && synced.updatedAt < localMutationAtRef.current) return;
      if (prev.updatedAt > 0 && synced.updatedAt + 2500 < prev.updatedAt && synced.videoUrl === prev.videoUrl) {
        return;
      }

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
      if (extractYouTubeVideoId(synced.videoUrl) && ytIframeRef.current?.contentWindow) {
        try {
          ytIframeRef.current.contentWindow.postMessage(
            JSON.stringify({
              event: 'command',
              func: synced.playing ? 'playVideo' : 'pauseVideo',
              args: [],
            }),
            'https://www.youtube.com'
          );
        } catch {
          // ignore
        }
      }

      // Direct HTML5 <video> / HLS sync
      if (videoRef.current && !synced.roomShutdown && !videoChanged) {
        suppressRemoteSyncRef.current = true;
        if (Math.abs(videoRef.current.currentTime - synced.currentTime) > 1.5) {
          try {
            videoRef.current.currentTime = synced.currentTime;
            setCurrentTime(synced.currentTime);
          } catch {
            // ignore before metadata
          }
        }
        if (synced.playing && videoRef.current.paused) {
          playVideoWithAutoplayRecovery(videoRef.current);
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

  // Attach native <video> or hls.js for HLS / direct stream URLs
  useEffect(() => {
    const vid = videoRef.current;
    if (!open || !vid || !resolvedMedia?.ok) return;
    if (activeKind !== 'hls' && activeKind !== 'video') return;

    const targetUrl = resolvedMedia.playbackUrl;
    const isHls = activeKind === 'hls';

    if (!isHls) {
      vid.src = targetUrl;
      if (partyRef.current.playing) {
        playVideoWithAutoplayRecovery(vid);
      }
      return () => {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      };
    }

    if (vid.canPlayType('application/vnd.apple.mpegurl')) {
      vid.src = targetUrl;
      if (partyRef.current.playing) {
        playVideoWithAutoplayRecovery(vid);
      }
      return () => {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      };
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
      });
      hls.loadSource(targetUrl);
      hls.attachMedia(vid);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (partyRef.current.playing) {
          playVideoWithAutoplayRecovery(vid);
        }
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          hls.destroy();
          setPlayerModeOverride('embed');
          setVideoNotice('Stream HLS bloqueou reprodução direta — alternado para Modo Embed protegido.');
        }
      });
      return () => {
        hls.destroy();
      };
    }

    vid.src = targetUrl;
    return () => {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    };
  }, [open, activeKind, resolvedMedia?.ok ? resolvedMedia.playbackUrl : '']);

  if (!open) return null;

  const updateParty = (patch: Partial<WatchPartyState>) => {
    const now = Date.now();
    localMutationAtRef.current = now;
    const next: WatchPartyState = {
      ...partyRef.current,
      ...patch,
      updatedAt: now,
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
    if (safeYtId && ytIframeRef.current?.contentWindow) {
      try {
        ytIframeRef.current.contentWindow.postMessage(
          JSON.stringify({
            event: 'command',
            func: nextPlaying ? 'playVideo' : 'pauseVideo',
            args: [],
          }),
          'https://www.youtube.com'
        );
      } catch {
        // ignore
      }
    }
    if (videoRef.current) {
      suppressRemoteSyncRef.current = true;
      if (nextPlaying) {
        playVideoWithAutoplayRecovery(videoRef.current);
      } else {
        videoRef.current.pause();
      }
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
    setLinkError('');
    setVideoNotice('');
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

    const resolved = resolveWatchPartyMediaUrl(trimmed);
    if (!resolved.ok) {
      setLinkError(resolved.reason);
      return;
    }

    setPermissionNotice('');
    setCurrentTime(0);
    setUrlInput(resolved.originalUrl);
    updateParty({
      videoUrl: resolved.originalUrl,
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
    setLinkError('');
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
    registerLocalWatchPartyBlob(blobUrl);
    setUrlInput(file.name);
    setVideoNotice('Arquivo local carregado só neste aparelho. Para sincronizar com amigos, cole um link da web.');
    updateParty({
      videoUrl: blobUrl,
      title: sanitizeSingleLineInput(file.name, 120) || 'Vídeo Local',
      uploaderId: user.id,
      uploaderName: user.name,
      uploaderHandle: user.handle,
      playing: true,
      currentTime: 0,
    });
  };

  const sendMessage = () => {
    if (party.roomShutdown) return;
    const cleanText = sanitizeTextInput(chatText, 600).trim();
    if (!cleanText) return;
    const scan = scanWatchPartyContent(cleanText);
    if (!scan.safe) {
      executeSentinelaKillSwitch({
        offendingLink: party.videoUrl || `chat://${cleanText.slice(0, 60)}`,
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
          sender: sanitizeSingleLineInput(user.handle, 60) || '@user',
          text: cleanText,
          createdAt: Date.now(),
        },
      ],
    });
    setChatText('');
  };

  const cyclePlaybackMode = () => {
    if (!resolvedMedia?.ok || resolvedMedia.kind === 'youtube' || resolvedMedia.isLocalBlob) return;
    const current = activeKind || resolvedMedia.kind;
    const next: 'video' | 'hls' | 'embed' =
      current === 'embed' ? 'video' : current === 'video' ? 'hls' : 'embed';
    setPlayerModeOverride(next);
    setVideoNotice(
      next === 'embed'
        ? 'Modo Embed protegido (Sandbox anti-script) ativado.'
        : next === 'hls'
          ? 'Modo Stream HLS (.m3u8) ativado.'
          : 'Modo Vídeo HTML5 direto ativado.'
    );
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
      <div className="flex h-full w-full max-w-md flex-col overflow-hidden bg-[#0B0B0D] md:h-[90dvh] md:max-h-[90dvh] md:max-w-4xl md:rounded-3xl md:hairline">
        <header className="flex shrink-0 items-center justify-between px-4 py-3 hairline-b">
          <div className="flex min-w-0 items-center gap-2">
            <Film size={17} className="shrink-0 text-up" />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">
                {isPublicCinema ? 'Cinema Público' : 'Cinema Privado'} · {sanitizeRenderText(roomTitle)}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-up">
                <ShieldCheck size={11} className="shrink-0" />
                <span>
                  {isPublicCinema
                    ? 'Sincronizado · Controle restrito a Devs/Mods'
                    : 'Sala privada · Anti-script ativo'}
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

        <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
          {/* Tela do Cinema */}
          <div
            ref={screenRef}
            className="relative aspect-video w-full shrink-0 max-h-[45dvh] md:max-h-[52dvh] bg-black hairline-b"
          >
            {!party.videoUrl ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                <Film size={26} className="text-text-3" />
                <p className="text-xs font-medium text-text-2">Nenhum vídeo carregado ainda</p>
                <p className="text-[11px] text-text-3">
                  {canControlMedia
                    ? 'Cole qualquer link (YouTube, Vimeo, Drive, Twitch, MP4, M3U8 ou site) para assistir junto.'
                    : 'Aguardando um Dev ou Moderador iniciar o filme na sala pública.'}
                </p>
              </div>
            ) : resolvedMedia && !resolvedMedia.ok ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                <ShieldAlert size={24} className="text-down" />
                <p className="text-xs font-semibold text-down">{resolvedMedia.reason}</p>
              </div>
            ) : activeKind === 'youtube' && safeYtId ? (
              <iframe
                key={`yt-${safeYtId}`}
                ref={ytIframeRef}
                src={`https://www.youtube.com/embed/${encodeURIComponent(safeYtId)}?autoplay=${party.playing ? 1 : 0}&enablejsapi=1&rel=0&playsinline=1&cc_load_policy=1&cc_lang_pref=pt&hl=pt-BR${
                  typeof window !== 'undefined' && /^https?:\/\//i.test(window.location?.origin || '')
                    ? `&origin=${encodeURIComponent(window.location.origin)}`
                    : ''
                }`}
                title="Reprodutor Watch Party YouTube"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-full w-full border-0"
              />
            ) : activeKind === 'embed' && resolvedMedia?.ok ? (
              <iframe
                key={`embed-${resolvedMedia.playbackUrl}`}
                src={resolvedMedia.playbackUrl}
                title="Reprodutor Watch Party Seguro"
                sandbox="allow-scripts allow-same-origin allow-presentation"
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-full w-full border-0 bg-black"
              />
            ) : (
              <video
                key={`vid-${activeKind}-${resolvedMedia?.ok ? resolvedMedia.playbackUrl : ''}`}
                ref={videoRef}
                playsInline
                controls
                muted={muted}
                onTimeUpdate={() => setCurrentTime(videoRef.current?.currentTime ?? 0)}
                onError={() => {
                  if (!resolvedMedia?.ok || resolvedMedia.isLocalBlob) {
                    setVideoNotice('Formato de vídeo não suportado diretamente pelo navegador.');
                    return;
                  }
                  setPlayerModeOverride('embed');
                  setVideoNotice('Reproduzindo no modo Embed protegido (Sandbox) porque o servidor não liberou stream direto.');
                }}
                onLoadedMetadata={() => {
                  const vid = videoRef.current;
                  const dur = vid?.duration ?? 0;
                  setDuration(Number.isFinite(dur) ? dur : 0);
                  if (vid && partyRef.current.currentTime > 1) {
                    try {
                      vid.currentTime = partyRef.current.currentTime;
                    } catch {
                      // ignore
                    }
                  }
                  if (vid && partyRef.current.playing && vid.paused) {
                    playVideoWithAutoplayRecovery(vid);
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

            {/* Avatares dos Participantes */}
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2">
              {allVoicePeers.slice(0, 4).map((peer) => (
                <div key={peer.id} className="rounded-full bg-black/60 p-0.5 backdrop-blur-sm">
                  <Avatar name={peer.name} src={peer.avatar} size={28} ring />
                </div>
              ))}
            </div>

            {autoplayMutedHint && muted && (activeKind === 'video' || activeKind === 'hls') && (
              <button
                type="button"
                onClick={() => {
                  setMuted(false);
                  setAutoplayMutedHint(false);
                  if (videoRef.current) {
                    videoRef.current.muted = false;
                    void videoRef.current.play().catch(() => {});
                  }
                }}
                className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 rounded-full bg-black/80 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md hairline"
              >
                <VolumeX size={13} className="text-up" />
                <span>Toque para ativar som</span>
              </button>
            )}
          </div>

          {/* Barra de Controle Sincronizada */}
          {party.videoUrl && resolvedMedia?.ok && (
            <div className="shrink-0 space-y-2 bg-surface-1 px-4 py-2.5 hairline-b">
              <div className="flex items-center gap-2.5">
                {canControlMedia && activeKind !== 'embed' && (
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={party.playing ? 'Pausar para todos' : 'Reproduzir para todos'}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-black"
                  >
                    {party.playing ? <Pause size={14} /> : <Play size={14} fill="currentColor" className="ml-0.5" />}
                  </button>
                )}

                {activeKind === 'video' || activeKind === 'hls' ? (
                  <>
                    <div
                      onClick={(e) => {
                        if (!canControlMedia || !videoRef.current || !duration || !Number.isFinite(duration)) return;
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
                      {formatDuration(currentTime)} / {duration ? formatDuration(duration) : 'AO VIVO'}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        const nextMuted = !muted;
                        setMuted(nextMuted);
                        setAutoplayMutedHint(false);
                        if (videoRef.current) videoRef.current.muted = nextMuted;
                      }}
                      aria-label={muted ? 'Ativar áudio do vídeo' : 'Silenciar vídeo'}
                      className="text-text-2 hover:text-white"
                    >
                      {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                    </button>
                  </>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-text-2">
                    <span className="truncate font-medium text-white">{resolvedMedia.providerLabel}</span>
                    <span className="truncate text-[11px] text-text-3">
                      {activeKind === 'youtube'
                        ? party.playing
                          ? 'Reproduzindo sincronizado'
                          : 'Pausado'
                        : 'Modo Embed Sandbox ativo'}
                    </span>
                  </div>
                )}

                {resolvedMedia.kind !== 'youtube' && !resolvedMedia.isLocalBlob && (
                  <button
                    type="button"
                    onClick={cyclePlaybackMode}
                    title="Alternar modo de reprodução (Vídeo Direto / HLS / Embed Sandbox)"
                    className="flex h-7 shrink-0 items-center gap-1 rounded-lg bg-surface-2 px-2 text-[10px] font-semibold text-text-2 hairline hover:text-white"
                  >
                    <RefreshCw size={11} />
                    <span>{activeKind === 'embed' ? 'Embed' : activeKind === 'hls' ? 'HLS' : 'Vídeo'}</span>
                  </button>
                )}

                {!resolvedMedia.isLocalBlob && (
                  <a
                    href={resolvedMedia.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    title="Se o site bloquear reprodução embutida, abra com segurança em nova aba"
                    aria-label="Abrir link externo em nova aba"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-text-2 hairline hover:text-white"
                  >
                    <ExternalLink size={12} />
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => {
                    void screenRef.current?.requestFullscreen?.().catch(() => {});
                  }}
                  aria-label="Tela cheia"
                  className="text-text-2 hover:text-white"
                >
                  <Maximize2 size={15} />
                </button>
              </div>
              {(videoNotice || resolvedMedia.mixedContentHttp) && (
                <p className="text-[11px] leading-snug text-amber-300/90">
                  {videoNotice ||
                    'Este link usa HTTP sem criptografia. Se o navegador bloquear em HTTPS, use https:// ou toque no ícone externo ao lado.'}
                </p>
              )}
            </div>
          )}

          {/* Carregador de Vídeo / URL (bloqueado para não-moderadores no Cinema Público) */}
          <div className="shrink-0 space-y-2 bg-surface-1/60 px-4 py-2.5 hairline-b">
            {canControlMedia ? (
              <form onSubmit={applyUrl} className="flex items-center gap-2">
                <div className="flex flex-1 items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 hairline">
                  <Link2 size={14} className="shrink-0 text-text-3" />
                  <input
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (linkError) setLinkError('');
                    }}
                    placeholder="Cole qualquer link (YouTube, Drive, Vimeo, Twitch, M3U8, MP4, site)…"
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

            {(permissionNotice || linkError) && (
              <p className="text-[11px] text-down">{permissionNotice || linkError}</p>
            )}

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-text-2">
                {allVoicePeers.length} na conversa · Proteção anti-script e sandbox ativa
              </span>
              {!isPublicCinema && onNotifyChat && (
                <button
                  type="button"
                  disabled={chatInviteSent}
                  onClick={() => {
                    const safeLabel = party.videoUrl && resolvedMedia?.ok
                      ? `🎬 Abri o Cinema Privado (${resolvedMedia.providerLabel}) — toque no ícone de cinema no topo para assistir comigo!`
                      : '🎬 Abri o Cinema Privado — toque no ícone de cinema no topo para entrar comigo!';
                    onNotifyChat(safeLabel);
                    setChatInviteSent(true);
                  }}
                  className="shrink-0 rounded-lg bg-up/15 px-2.5 py-1 text-[11px] font-semibold text-up hover:bg-up/25 disabled:opacity-60"
                >
                  {chatInviteSent ? 'Convite enviado' : 'Chamar no chat'}
                </button>
              )}
            </div>
          </div>

          {/* Chat do Cinema ao Vivo */}
          <div className="min-h-[140px] flex-1 space-y-2.5 px-4 py-3">
            {party.messages.length === 0 ? (
              <p className="py-8 text-center text-xs text-text-3">
                Chat do cinema ao vivo. Envie uma mensagem enquanto assistem.
              </p>
            ) : (
              party.messages.map((m) => (
                <div key={m.id} className="text-xs leading-relaxed">
                  <span className="mr-2 font-semibold text-white">{sanitizeRenderText(m.sender)}</span>
                  <span className="break-words text-text-2">{sanitizeRenderText(m.text)}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 bg-[#0B0B0D] px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] hairline-t">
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
