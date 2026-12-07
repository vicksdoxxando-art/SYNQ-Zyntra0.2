import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { ExternalLink, Maximize2, Pause, Play, RefreshCw, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { sanitizeStrictHttpsStreamUrl } from '@/utils/sanitize';

interface CinemaSubtitleTrack {
  id: string;
  url: string;
  lang: string;
}

interface CinemaTrailerFrameProps {
  youtubeId?: string;
  videoUrl?: string;
  isHlsStream?: boolean;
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

  const useAddonEmbed = Boolean(effectiveEmbedUrl);
  const useDirectMp4 = Boolean(!useAddonEmbed && safeVideoUrl && !mp4Broken);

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
    setUseEmbedFallback(false);
    setActiveImgIndex(0);
    errorReportedRef.current = false;
  }, [youtubeId, videoUrl, isHlsStream, addonUrl, imdbId, backdropUrl, coverImageUrl, initialMuted, autoPlay]);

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
    if (useAddonEmbed || useDirectMp4 || !youtubeId || ytBroken) return;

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
  }, [useAddonEmbed, useDirectMp4, youtubeId, ytBroken, onPlaybackError]);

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
    if (useDirectMp4 && videoRef.current) {
      videoRef.current.muted = nextMuted;
    } else {
      sendYoutubeCommand(nextMuted ? 'mute' : 'unMute');
    }
  };

  const togglePlay = () => {
    const nextPlaying = !playing;
    setPlaying(nextPlaying);
    if (useDirectMp4 && videoRef.current) {
      if (nextPlaying) {
        void videoRef.current.play().catch(() => undefined);
      } else {
        videoRef.current.pause();
      }
    } else {
      sendYoutubeCommand(nextPlaying ? 'playVideo' : 'pauseVideo');
    }
  };

  const restartVideo = () => {
    setPlaying(true);
    if (useDirectMp4 && videoRef.current) {
      videoRef.current.currentTime = 0;
      void videoRef.current.play().catch(() => undefined);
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

  // Official YouTube embed with minimal UI overlays on hero background
  const embedSrc =
    !useAddonEmbed && !useDirectMp4 && youtubeId && !ytBroken
      ? `https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?autoplay=${
          autoPlay ? 1 : 0
        }&mute=${initialMuted ? 1 : 0}&controls=${
          isHeroBackground ? 0 : 1
        }&rel=0&playsinline=1&fs=${isHeroBackground ? 0 : 1}&iv_load_policy=3&modestbranding=1&cc_load_policy=1&cc_lang_pref=pt&hl=pt-BR&loop=1&playlist=${encodeURIComponent(
          youtubeId
        )}&enablejsapi=1${originParam}`
      : '';

  const hasActiveVideo = useAddonEmbed || useDirectMp4 || Boolean(embedSrc);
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

      {/* Direct Native HTML5 MP4 / HLS Video Playback (strict https validated) */}
      {useDirectMp4 && safeVideoUrl && (
        <video
          ref={videoRef}
          key={`mp4-${safeVideoUrl}`}
          autoPlay={autoPlay}
          muted={muted}
          controls={!isHeroBackground}
          crossOrigin={subtitles.length > 0 ? 'anonymous' : undefined}
          loop
          playsInline
          onPlaying={() => {
            setVideoPlaying(true);
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onError={() => {
            if (!isHlsUrl) {
              setMp4Broken(true);
              setVideoPlaying(false);
            }
          }}
          className="absolute inset-0 z-10 h-full w-full bg-black object-contain"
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
      )}

      {/* Official YouTube Player */}
      {embedSrc && (
        <iframe
          ref={iframeRef}
          key={`yt-${youtubeId}-${autoPlay ? '1' : '0'}-${isHeroBackground ? 'bg' : 'fg'}`}
          src={embedSrc}
          title={title}
          onLoad={() => {
            subscribeYoutubeListening();
            window.setTimeout(subscribeYoutubeListening, 550);
            if (!isHeroBackground) {
              setVideoPlaying(true);
            }
          }}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          className={`absolute inset-0 z-10 h-full w-full border-0 transition-opacity duration-500 ${
            isHeroBackground
              ? `${videoPlaying ? 'opacity-100' : 'opacity-0'} pointer-events-none select-none`
              : 'opacity-100 pointer-events-auto'
          }`}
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
