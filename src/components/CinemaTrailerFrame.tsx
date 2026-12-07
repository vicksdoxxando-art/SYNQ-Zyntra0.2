import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import type WebTorrent from 'webtorrent';
import type { Torrent, WebTorrentFile, WebTorrentServer } from 'webtorrent';
import { ExternalLink, Maximize2, Pause, Play, RefreshCw, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { sanitizeStrictHttpsStreamUrl } from '@/utils/sanitize';

const WEBRTC_FALLBACK_TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.files.fm:7073/announce',
];

let sharedWtClient: WebTorrent | null = null;
let sharedWtServerReady: Promise<WebTorrentServer | null> | null = null;

async function getSharedWebTorrentClient(): Promise<WebTorrent> {
  if (sharedWtClient && !sharedWtClient.destroyed) return sharedWtClient;
  const mod = await import('webtorrent');
  const WebTorrentCtor = (mod.default ?? mod) as unknown as typeof WebTorrent;
  sharedWtClient = new WebTorrentCtor({
    tracker: {
      announce: WEBRTC_FALLBACK_TRACKERS,
    },
  });
  return sharedWtClient;
}

async function ensureWebTorrentSwServer(client: WebTorrent): Promise<WebTorrentServer | null> {
  if (sharedWtServerReady) return sharedWtServerReady;
  sharedWtServerReady = (async () => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    try {
      const reg = await navigator.serviceWorker.register('/wt-sw.js', { scope: '/wt/' });
      if (!reg.active) {
        await new Promise<void>((resolve) => {
          const worker = reg.installing || reg.waiting;
          if (!worker) {
            resolve();
            return;
          }
          const timer = window.setTimeout(resolve, 3500);
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') {
              window.clearTimeout(timer);
              resolve();
            }
          });
        });
      }
      const server = client.createServer({ controller: reg });
      return server;
    } catch {
      return null;
    }
  })();
  return sharedWtServerReady;
}

function pickBestTorrentVideoFile(torrent: Torrent, preferredIdx?: number): WebTorrentFile | undefined {
  const files = torrent.files || [];
  if (typeof preferredIdx === 'number' && preferredIdx >= 0 && preferredIdx < files.length) {
    const candidate = files[preferredIdx];
    if (candidate && /\.(mp4|m4v|webm|mov|mkv|avi|ts)$/i.test(candidate.name)) {
      return candidate;
    }
  }
  const browserNative = files
    .filter((f) => /\.(mp4|m4v|webm|mov)$/i.test(f.name))
    .sort((a, b) => b.length - a.length);
  if (browserNative[0]) return browserNative[0];

  const anyVideo = files
    .filter((f) => /\.(mkv|avi|ts|flv|mpg|mpeg)$/i.test(f.name))
    .sort((a, b) => b.length - a.length);
  if (anyVideo[0]) return anyVideo[0];

  return [...files].sort((a, b) => b.length - a.length)[0];
}

interface CinemaSubtitleTrack {
  id: string;
  url: string;
  lang: string;
}

interface CinemaTrailerFrameProps {
  youtubeId?: string;
  videoUrl?: string;
  isHlsStream?: boolean;
  p2pMagnetUri?: string;
  p2pInfoHash?: string;
  p2pFileIdx?: number;
  p2pTrackers?: string[];
  subtitles?: CinemaSubtitleTrack[];
  addonUrl?: string;
  imdbId?: string;
  title: string;
  autoPlay?: boolean;
  initialMuted?: boolean;
  showControls?: boolean;
  backdropUrl?: string;
  coverImageUrl?: string;
  className?: string;
  isHeroBackground?: boolean;
  onPlaybackError?: () => void;
  onRequestSwitchServer?: () => void;
}

export function CinemaTrailerFrame({
  youtubeId = '',
  videoUrl,
  isHlsStream = false,
  p2pMagnetUri,
  p2pInfoHash,
  p2pFileIdx,
  p2pTrackers,
  subtitles = [],
  addonUrl,
  imdbId,
  title,
  autoPlay = true,
  initialMuted = true,
  showControls = true,
  backdropUrl,
  coverImageUrl,
  className = '',
  isHeroBackground = false,
  onPlaybackError,
  onRequestSwitchServer,
}: CinemaTrailerFrameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const errorReportedRef = useRef(false);

  const [muted, setMuted] = useState(initialMuted);
  const [playing, setPlaying] = useState(autoPlay);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [ytBroken, setYtBroken] = useState(false);
  const [mp4Broken, setMp4Broken] = useState(false);
  const [p2pBroken, setP2pBroken] = useState(false);
  const [p2pStatus, setP2pStatus] = useState<{
    state: 'idle' | 'connecting' | 'streaming' | 'no_webrtc_peers' | 'error';
    peers: number;
    progressPct: number;
    speedMbps: string;
    fileName?: string;
    errorMsg?: string;
  }>({ state: 'idle', peers: 0, progressPct: 0, speedMbps: '0.00' });
  const [useEmbedFallback, setUseEmbedFallback] = useState(false);
  const [activeImgIndex, setActiveImgIndex] = useState(0);

  const safeAddonUrl = addonUrl ? sanitizeStrictHttpsStreamUrl(addonUrl) : null;
  const safeVideoUrl = videoUrl ? sanitizeStrictHttpsStreamUrl(videoUrl) : null;
  const effectiveEmbedUrl = safeAddonUrl || (useEmbedFallback ? safeVideoUrl : null);
  const isHlsUrl = Boolean(
    safeVideoUrl &&
      !useEmbedFallback &&
      (isHlsStream || /\.m3u8(?:$|\?)|[/?&]format=m3u8\b|\/hls(?:\/|\?|$)/i.test(safeVideoUrl))
  );

  const validHash =
    p2pInfoHash && /^(?:[a-f0-9]{40}|[a-z2-7]{32})$/i.test(p2pInfoHash.trim())
      ? p2pInfoHash.trim().toLowerCase()
      : '';
  const safeMagnet = p2pMagnetUri && /^magnet:\?xt=urn:btih:/i.test(p2pMagnetUri.trim()) ? p2pMagnetUri.trim() : '';

  const useAddonEmbed = Boolean(effectiveEmbedUrl);
  const useDirectMp4 = Boolean(!useAddonEmbed && safeVideoUrl && !mp4Broken);
  const useP2pVideo = Boolean(!useAddonEmbed && !useDirectMp4 && (safeMagnet || validHash) && !p2pBroken);

  const validImdb = imdbId && /^tt\d{5,}$/i.test(imdbId) ? imdbId : undefined;
  const candidateImages = [
    backdropUrl,
    validImdb ? `https://images.metahub.space/background/medium/${validImdb}/img` : undefined,
    coverImageUrl,
    validImdb ? `https://images.metahub.space/poster/medium/${validImdb}/img` : undefined,
    youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/sddefault.jpg` : undefined,
    youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : undefined,
  ].filter((v, i, arr): v is string => Boolean(v && arr.indexOf(v) === i));

  const currentImg = candidateImages[activeImgIndex];

  useEffect(() => {
    setMuted(initialMuted);
    setPlaying(autoPlay);
    setVideoPlaying(false);
    setYtBroken(false);
    setMp4Broken(false);
    setP2pBroken(false);
    setP2pStatus({ state: 'idle', peers: 0, progressPct: 0, speedMbps: '0.00' });
    setUseEmbedFallback(false);
    setActiveImgIndex(0);
    errorReportedRef.current = false;
  }, [
    youtubeId,
    videoUrl,
    isHlsStream,
    p2pMagnetUri,
    p2pInfoHash,
    p2pFileIdx,
    addonUrl,
    imdbId,
    backdropUrl,
    coverImageUrl,
    initialMuted,
    autoPlay,
  ]);

  // In-browser WebTorrent P2P streaming (no proxy through SYNQ backend)
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!useP2pVideo || !videoEl) return;

    let cancelled = false;
    let activeTorrent: Torrent | null = null;
    let statsTimer: number | null = null;
    let noPeersTimer: number | null = null;
    let objectBlobUrl: string | null = null;
    const targetTrackers = Array.from(
      new Set([
        ...(p2pTrackers || []).filter((t) => /^wss:\/\//i.test(t)),
        ...WEBRTC_FALLBACK_TRACKERS,
      ])
    );

    const torrentId =
      safeMagnet ||
      `magnet:?xt=urn:btih:${validHash}${targetTrackers
        .map((tr) => `&tr=${encodeURIComponent(tr)}`)
        .join('')}`;

    setP2pStatus({ state: 'connecting', peers: 0, progressPct: 0, speedMbps: '0.00' });

    void (async () => {
      try {
        const client = await getSharedWebTorrentClient();
        if (cancelled) return;
        const swServer = await ensureWebTorrentSwServer(client);
        if (cancelled) return;

        const existing = await client.get(torrentId);
        if (cancelled) return;

        const attachTorrent = (torrent: Torrent) => {
          if (cancelled) return;
          activeTorrent = torrent;
          const file = pickBestTorrentVideoFile(torrent, p2pFileIdx);
          if (!file) {
            setP2pStatus((prev) => ({
              ...prev,
              state: 'error',
              errorMsg: 'Nenhum arquivo de vídeo compatível encontrado neste torrent.',
            }));
            return;
          }

          file.select();
          setP2pStatus({
            state: 'streaming',
            peers: torrent.numPeers,
            progressPct: Math.round(torrent.progress * 100),
            speedMbps: (torrent.downloadSpeed / (1024 * 1024)).toFixed(2),
            fileName: file.name,
          });

          if (swServer) {
            try {
              file.streamTo(videoEl);
              if (autoPlay) void videoEl.play().catch(() => undefined);
            } catch {
              void file.blob().then((blob) => {
                if (cancelled) return;
                objectBlobUrl = URL.createObjectURL(blob);
                videoEl.src = objectBlobUrl;
                if (autoPlay) void videoEl.play().catch(() => undefined);
              });
            }
          } else {
            void file.blob().then((blob) => {
              if (cancelled) return;
              objectBlobUrl = URL.createObjectURL(blob);
              videoEl.src = objectBlobUrl;
              if (autoPlay) void videoEl.play().catch(() => undefined);
            });
          }

          statsTimer = window.setInterval(() => {
            if (cancelled || !activeTorrent) return;
            setP2pStatus({
              state: activeTorrent.numPeers > 0 || activeTorrent.progress > 0 ? 'streaming' : 'connecting',
              peers: activeTorrent.numPeers,
              progressPct: Math.round(activeTorrent.progress * 100),
              speedMbps: (activeTorrent.downloadSpeed / (1024 * 1024)).toFixed(2),
              fileName: file.name,
            });
          }, 1000);
        };

        noPeersTimer = window.setTimeout(() => {
          if (cancelled) return;
          setP2pStatus((prev) =>
            prev.peers === 0 && prev.progressPct === 0 && prev.state === 'connecting'
              ? { ...prev, state: 'no_webrtc_peers' }
              : prev
          );
        }, 20_000);

        if (existing) {
          if (existing.ready) {
            attachTorrent(existing);
          } else {
            existing.once('ready', () => attachTorrent(existing));
          }
          return;
        }

        const added = client.add(torrentId, {
          announce: targetTrackers,
          strategy: 'sequential',
          maxWebConns: 8,
        });
        activeTorrent = added;

        if (added.ready) {
          attachTorrent(added);
        } else {
          added.once('ready', () => attachTorrent(added));
        }

        added.on('error', (err: unknown) => {
          if (cancelled) return;
          const msg = err instanceof Error ? err.message : String(err || 'Erro WebTorrent');
          setP2pStatus((prev) => ({ ...prev, state: 'error', errorMsg: msg }));
        });
      } catch (err) {
        if (cancelled) return;
        setP2pStatus({
          state: 'error',
          peers: 0,
          progressPct: 0,
          speedMbps: '0.00',
          errorMsg: err instanceof Error ? err.message : 'Falha ao iniciar WebTorrent no navegador.',
        });
      }
    })();

    return () => {
      cancelled = true;
      if (statsTimer) window.clearInterval(statsTimer);
      if (noPeersTimer) window.clearTimeout(noPeersTimer);
      if (objectBlobUrl) {
        URL.revokeObjectURL(objectBlobUrl);
      }
      if (videoEl) {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      }
      if (activeTorrent && !activeTorrent.destroyed) {
        try {
          activeTorrent.destroy({ destroyStore: true });
        } catch {
          // ignore cleanup failure
        }
      }
    };
  }, [useP2pVideo, safeMagnet, validHash, p2pFileIdx, p2pTrackers, autoPlay]);

  // Attach hls.js for .m3u8 / HLS addon streams on browsers without native HLS (Chrome/Edge/Firefox/Android)
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!useDirectMp4 || !safeVideoUrl || !videoEl) return;

    if (!isHlsUrl) {
      videoEl.src = safeVideoUrl;
      if (autoPlay) {
        void videoEl.play().catch(() => undefined);
      }
      return;
    }

    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = safeVideoUrl;
      if (autoPlay) {
        void videoEl.play().catch(() => undefined);
      }
      return;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
      });
      hls.loadSource(safeVideoUrl);
      hls.attachMedia(videoEl);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (autoPlay) {
          void videoEl.play().catch(() => undefined);
        }
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          hls.destroy();
          setMp4Broken(true);
          setVideoPlaying(false);
        }
      });
      return () => {
        hls.destroy();
      };
    }

    videoEl.src = safeVideoUrl;
  }, [useDirectMp4, safeVideoUrl, isHlsUrl, autoPlay]);

  useEffect(() => {
    if (useAddonEmbed || useDirectMp4 || useP2pVideo || !youtubeId || ytBroken) return;

    const handleMessage = (event: MessageEvent) => {
      if (
        typeof event.origin === 'string' &&
        !event.origin.includes('youtube.com') &&
        !event.origin.includes('youtube-nocookie.com')
      ) {
        return;
      }
      if (typeof event.data !== 'string' || !event.data.startsWith('{')) return;
      try {
        const msg = JSON.parse(event.data) as {
          event?: string;
          info?: number | { playerState?: number };
        };
        if (msg.event === 'onError') {
          setYtBroken(true);
          setVideoPlaying(false);
          if (!errorReportedRef.current) {
            errorReportedRef.current = true;
            onPlaybackError?.();
          }
          return;
        }
        const playerState =
          msg.event === 'onStateChange'
            ? typeof msg.info === 'number'
              ? msg.info
              : undefined
            : msg.event === 'infoDelivery' && typeof msg.info === 'object'
              ? msg.info?.playerState
              : undefined;

        if (playerState === 1) {
          setVideoPlaying(true);
          setPlaying(true);
        } else if (playerState === 2) {
          setPlaying(false);
        }
      } catch {
        // ignore non-JSON messages
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [useAddonEmbed, useDirectMp4, useP2pVideo, youtubeId, ytBroken, onPlaybackError]);

  const sendYoutubeCommand = (func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({
        event: 'command',
        func,
        args,
      }),
      'https://www.youtube.com'
    );
  };

  const subscribeYoutubeListening = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'listening' }), 'https://www.youtube.com');
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if ((useDirectMp4 || useP2pVideo) && videoRef.current) {
      videoRef.current.muted = nextMuted;
    } else {
      sendYoutubeCommand(nextMuted ? 'mute' : 'unMute');
    }
  };

  const togglePlay = () => {
    const nextPlaying = !playing;
    setPlaying(nextPlaying);
    if ((useDirectMp4 || useP2pVideo) && videoRef.current) {
      if (nextPlaying) {
        void videoElPlaySafe(videoRef.current);
      } else {
        videoRef.current.pause();
      }
    } else {
      sendYoutubeCommand(nextPlaying ? 'playVideo' : 'pauseVideo');
    }
  };

  const videoElPlaySafe = (el: HTMLVideoElement) => {
    void el.play().catch(() => undefined);
  };

  const restartVideo = () => {
    setPlaying(true);
    if ((useDirectMp4 || useP2pVideo) && videoRef.current) {
      videoRef.current.currentTime = 0;
      videoElPlaySafe(videoRef.current);
    } else {
      sendYoutubeCommand('seekTo', [0, true]);
      sendYoutubeCommand('playVideo');
    }
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => undefined);
    }
  };

  const originParam =
    typeof window !== 'undefined' && window.location?.origin
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';

  // Official YouTube embed: disable forced closed-captions and keyboard prompts on Hero background
  const embedSrc =
    !useAddonEmbed && !useDirectMp4 && !useP2pVideo && youtubeId && !ytBroken
      ? `https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?autoplay=${
          autoPlay ? 1 : 0
        }&mute=${initialMuted ? 1 : 0}&controls=${
          isHeroBackground ? 0 : 1
        }&rel=0&playsinline=1&fs=${isHeroBackground ? 0 : 1}&iv_load_policy=3&modestbranding=1&cc_load_policy=${
          isHeroBackground ? 0 : 1
        }${isHeroBackground ? '&disablekb=1' : '&cc_lang_pref=pt'}&hl=pt-BR&loop=1&playlist=${encodeURIComponent(
          youtubeId
        )}&enablejsapi=1${originParam}`
      : '';

  const hasActiveVideo = useAddonEmbed || useDirectMp4 || useP2pVideo || Boolean(embedSrc);
  const hasPositionClass = /\b(absolute|fixed|sticky|relative)\b/.test(className);

  return (
    <div
      ref={containerRef}
      className={`group ${hasPositionClass ? '' : 'relative'} overflow-hidden bg-[#111521] ${className}`}
    >
      {/* Crisp Backdrop / Cover Art Layer */}
      {!useAddonEmbed && currentImg ? (
        <img
          src={currentImg}
          alt={title}
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalWidth <= 140 && activeImgIndex + 1 < candidateImages.length) {
              setActiveImgIndex((i) => i + 1);
            }
          }}
          onError={() => {
            if (activeImgIndex + 1 < candidateImages.length) {
              setActiveImgIndex((i) => i + 1);
            }
          }}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700 ${
            (videoPlaying || (!isHeroBackground && Boolean(embedSrc))) && !ytBroken
              ? 'opacity-0'
              : 'opacity-100'
          }`}
        />
      ) : !useAddonEmbed ? (
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_75%_30%,rgba(0,209,143,0.22),transparent_52%),radial-gradient(circle_at_25%_80%,rgba(56,189,248,0.16),transparent_55%),linear-gradient(135deg,#121826_0%,#0B0B0D_65%,#111924_100%)]" />
      ) : null}

      {/* Strict HTTPS Local Addon External Stream Embed (only when user-configured) */}
      {useAddonEmbed && effectiveEmbedUrl && (
        <>
          <iframe
            key={`addon-${effectiveEmbedUrl}`}
            src={effectiveEmbedUrl}
            title={`${title} · Addon Local`}
            sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="no-referrer"
            className="absolute inset-0 z-20 h-full w-full border-0 bg-[#0B0B0D]"
          />
          {onRequestSwitchServer && !isHeroBackground && (
            <div className="pointer-events-none absolute right-3 top-3 z-30 flex items-center gap-1.5">
              <button
                type="button"
                onClick={onRequestSwitchServer}
                className="pointer-events-auto flex h-8 items-center gap-1.5 rounded-full bg-black/75 px-3 text-[11px] font-semibold text-white backdrop-blur-md hairline transition hover:bg-black"
              >
                <RefreshCw size={12} className="text-up" />
                <span>Trocar Fonte</span>
              </button>
            </div>
          )}
        </>
      )}

      {/* Direct Native HTML5 MP4 / HLS / WebTorrent P2P Video Playback */}
      {(useDirectMp4 || useP2pVideo) && (
        <>
          <video
            ref={videoRef}
            key={useP2pVideo ? `p2p-${safeMagnet || validHash}-${p2pFileIdx ?? 0}` : `mp4-${safeVideoUrl}`}
            autoPlay={autoPlay}
            muted={muted}
            controls={!isHeroBackground}
            crossOrigin={!useP2pVideo && subtitles.length > 0 ? 'anonymous' : undefined}
            loop
            playsInline
            onPlaying={() => {
              setVideoPlaying(true);
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            onError={() => {
              if (useP2pVideo) {
                setP2pBroken(true);
                setVideoPlaying(false);
              } else if (!isHlsUrl) {
                setMp4Broken(true);
                setVideoPlaying(false);
              }
            }}
            className={`absolute inset-0 z-10 h-full w-full bg-black ${
              isHeroBackground ? 'object-cover' : 'object-contain'
            }`}
          >
            {subtitles.map((sub, idx) => {
              const safeSubUrl = sanitizeStrictHttpsStreamUrl(sub.url);
              if (!safeSubUrl) return null;
              return (
                <track
                  key={sub.id || idx}
                  kind="subtitles"
                  src={safeSubUrl}
                  srcLang={sub.lang}
                  label={sub.lang}
                  default={idx === 0}
                />
              );
            })}
          </video>

          {useP2pVideo && !isHeroBackground && (
            <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-col gap-1.5">
              <div className="inline-flex w-fit items-center gap-2 rounded-full bg-black/75 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md hairline">
                <span
                  className={`h-2 w-2 rounded-full ${
                    p2pStatus.state === 'streaming'
                      ? 'bg-up animate-pulse'
                      : p2pStatus.state === 'error'
                        ? 'bg-down'
                        : 'bg-amber-400 animate-pulse'
                  }`}
                />
                <span>
                  {p2pStatus.state === 'connecting'
                    ? `Conectando P2P no navegador… (${p2pStatus.peers} peers)`
                    : p2pStatus.state === 'no_webrtc_peers'
                      ? 'Aguardando peers WebRTC no navegador (0 peers encontrados até agora)…'
                      : p2pStatus.state === 'error'
                        ? p2pStatus.errorMsg || 'Falha no stream P2P'
                        : `P2P · ${p2pStatus.peers} peers · ${p2pStatus.progressPct}% · ${p2pStatus.speedMbps} MB/s`}
                </span>
              </div>
              {p2pStatus.state === 'no_webrtc_peers' && (
                <div className="pointer-events-auto max-w-sm rounded-xl bg-black/80 px-3 py-2 text-[11px] text-amber-200 backdrop-blur-md hairline">
                  Torrents sem seeds WebRTC (TCP apenas) podem não conectar direto no navegador. Se não iniciar, tente outra fonte acima.
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Official YouTube Player (Container-Query 16:9 Cover Framing on Hero prevents mobile top/bottom letterbox bars) */}
      {embedSrc && isHeroBackground && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden [container-type:size]">
          <iframe
            ref={iframeRef}
            key={`yt-${youtubeId}-${autoPlay ? '1' : '0'}-bg`}
            src={embedSrc}
            title={title}
            onLoad={() => {
              subscribeYoutubeListening();
              window.setTimeout(subscribeYoutubeListening, 550);
            }}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[max(100cqw,calc(100cqh*1.7778))] h-[max(100cqh,calc(100cqw*0.5625))] scale-[1.06] select-none border-0 transition-opacity duration-500 ${
              videoPlaying ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </div>
      )}

      {embedSrc && !isHeroBackground && (
        <iframe
          ref={iframeRef}
          key={`yt-${youtubeId}-${autoPlay ? '1' : '0'}-fg`}
          src={embedSrc}
          title={title}
          onLoad={() => {
            subscribeYoutubeListening();
            window.setTimeout(subscribeYoutubeListening, 550);
            setVideoPlaying(true);
          }}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          className="pointer-events-auto absolute inset-0 z-10 h-full w-full border-0 opacity-100 transition-opacity duration-500"
        />
      )}

      {/* Subtle top edge fade */}
      {isHeroBackground && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-20 bg-gradient-to-b from-black/65 to-transparent" />
      )}

      {/* Overlay Controls */}
      {showControls && hasActiveVideo && !useAddonEmbed && isHeroBackground && (
        <div className="absolute bottom-5 right-4 z-20 flex items-center gap-2 sm:bottom-8 sm:right-6">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Ativar som do trailer' : 'Silenciar trailer'}
            className="flex h-10 items-center gap-1.5 rounded-full bg-black/65 px-3 text-xs font-semibold text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-black/90"
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} className="text-up" />}
            <span className="hidden sm:inline">{muted ? 'Som' : 'Mudo'}</span>
          </button>
        </div>
      )}

      {showControls && hasActiveVideo && !useAddonEmbed && !isHeroBackground && !embedSrc && (
        <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-center justify-end gap-1.5">
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? 'Pausar reprodução' : 'Reproduzir'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-white hover:text-black"
            >
              {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" className="ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={restartVideo}
              aria-label="Reiniciar"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-white/20"
            >
              <RotateCcw size={14} />
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Ativar som' : 'Silenciar'}
              className="flex h-9 items-center gap-1.5 rounded-full bg-black/70 px-2.5 text-xs font-semibold text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-white/20"
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} className="text-up" />}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Tela cheia"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-white/20"
            >
              <Maximize2 size={14} />
            </button>
          </div>
        </div>
      )}
      {mp4Broken && !hasActiveVideo && !isHeroBackground && safeVideoUrl && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/75 p-4 text-center backdrop-blur-sm">
          <p className="max-w-md text-xs text-white/90">
            Este formato/servidor não aceitou reprodução nativa direta no navegador. Você pode tentar no modo Embed
            ou abrir a fonte externa HTTPS diretamente:
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMp4Broken(false);
                setUseEmbedFallback(true);
              }}
              className="liquid-glass-accent flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold text-black"
            >
              <Play size={13} fill="currentColor" />
              <span>Tentar Modo Embed</span>
            </button>
            <a
              href={safeVideoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="liquid-glass-btn flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white"
            >
              <ExternalLink size={13} />
              <span>Abrir Link Direto</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
