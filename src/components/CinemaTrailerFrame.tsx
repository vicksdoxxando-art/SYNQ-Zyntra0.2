import { useEffect, useRef, useState } from 'react';
import { Maximize2, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';

interface CinemaTrailerFrameProps {
  youtubeId?: string;
  videoUrl?: string;
  title: string;
  autoPlay?: boolean;
  initialMuted?: boolean;
  showControls?: boolean;
  backdropUrl?: string;
  coverImageUrl?: string;
  className?: string;
  isHeroBackground?: boolean;
  onPlaybackError?: () => void;
}

export function CinemaTrailerFrame({
  youtubeId = '',
  videoUrl,
  title,
  autoPlay = true,
  initialMuted = true,
  showControls = true,
  backdropUrl,
  coverImageUrl,
  className = '',
  isHeroBackground = false,
  onPlaybackError,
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
  const [activeImgIndex, setActiveImgIndex] = useState(0);

  const useDirectMp4 = Boolean(videoUrl && !mp4Broken);

  // Ordered candidate images so Hero / Theater NEVER renders a black void even if maxresdefault 404s
  const candidateImages = [
    backdropUrl,
    coverImageUrl,
    youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : undefined,
  ].filter((v, i, arr): v is string => Boolean(v && arr.indexOf(v) === i));

  const currentImg = candidateImages[activeImgIndex];

  useEffect(() => {
    setMuted(initialMuted);
    setPlaying(autoPlay);
    setVideoPlaying(false);
    setYtBroken(false);
    setMp4Broken(false);
    setActiveImgIndex(0);
    errorReportedRef.current = false;
  }, [youtubeId, videoUrl, initialMuted, autoPlay]);

  // Listen to YouTube IFrame API messages: only crossfade once video ACTUALLY starts playing;
  // if YouTube returns an error (private / login required / embed blocked), hide iframe immediately!
  useEffect(() => {
    if (useDirectMp4 || !youtubeId || ytBroken) return;

    const handleMessage = (event: MessageEvent) => {
      if (
        typeof event.origin === 'string' &&
        !event.origin.includes('youtube-nocookie.com') &&
        !event.origin.includes('youtube.com')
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

    // Timeout guard: if autoplay is enabled and YouTube failed silently (e.g. private video without event),
    // keep cover art visible and request a fresh verified trailer automatically
    const watchdog = window.setTimeout(() => {
      if (autoPlay && !videoPlaying && !errorReportedRef.current) {
        setYtBroken(true);
        errorReportedRef.current = true;
        onPlaybackError?.();
      }
    }, 6500);

    return () => {
      window.removeEventListener('message', handleMessage);
      window.clearTimeout(watchdog);
    };
  }, [useDirectMp4, youtubeId, ytBroken, autoPlay, videoPlaying, onPlaybackError]);

  const sendYoutubeCommand = (func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({
        event: 'command',
        func,
        args,
      }),
      '*'
    );
  };

  const subscribeYoutubeListening = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'listening' }), '*');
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

  const embedSrc =
    !useDirectMp4 && youtubeId && !ytBroken
      ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeId)}?autoplay=${
          autoPlay ? 1 : 0
        }&mute=${initialMuted ? 1 : 0}&controls=0&modestbranding=1&iv_load_policy=3&rel=0&playsinline=1&fs=0&disablekb=1&loop=1&playlist=${encodeURIComponent(
          youtubeId
        )}&enablejsapi=1${originParam}`
      : '';

  const hasActiveVideo = useDirectMp4 || Boolean(embedSrc);

  return (
    <div
      ref={containerRef}
      className={`group relative overflow-hidden bg-[#0E1016] ${className}`}
    >
      {/* Underlying cinema backdrop art: stays 100% visible until video frames ACTUALLY start playing */}
      {currentImg ? (
        <img
          src={currentImg}
          alt={title}
          referrerPolicy="no-referrer"
          onError={() => {
            if (activeImgIndex + 1 < candidateImages.length) {
              setActiveImgIndex((i) => i + 1);
            }
          }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
            videoPlaying && !ytBroken ? 'opacity-0' : 'opacity-100'
          }`}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-[#131824] via-[#0B0B0D] to-[#0E1F1A]" />
      )}

      {/* Direct Native HTML5 MP4 Playback (0% YouTube, 0% Login, 0% YouTuber branding) */}
      {useDirectMp4 && (
        <video
          ref={videoRef}
          key={`mp4-${videoUrl}`}
          src={videoUrl}
          autoPlay={autoPlay}
          muted={muted}
          loop
          playsInline
          onPlaying={() => {
            setVideoPlaying(true);
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onError={() => {
            setMp4Broken(true);
            setVideoPlaying(false);
          }}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {/* Frameless masked YouTube player: hidden via opacity-0 until PLAYING confirmed; unmounted on error so "Este vídeo é privado / Fazer login" NEVER renders */}
      {embedSrc && (
        <iframe
          ref={iframeRef}
          key={`yt-${youtubeId}-${autoPlay ? '1' : '0'}`}
          src={embedSrc}
          title={title}
          onLoad={() => {
            subscribeYoutubeListening();
            window.setTimeout(subscribeYoutubeListening, 550);
          }}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          className={`pointer-events-none select-none absolute inset-0 h-full w-full border-0 transition-opacity duration-700 ${
            videoPlaying ? 'opacity-100' : 'opacity-0'
          } ${isHeroBackground ? 'scale-[1.24]' : 'scale-[1.15]'}`}
        />
      )}

      {/* Corner protective cinema scrims */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/80 via-black/30 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />

      {/* Custom SYNQ Cinema controls */}
      {showControls && hasActiveVideo && (
        <div
          className={`absolute z-20 flex items-center gap-2 ${
            isHeroBackground
              ? 'bottom-5 right-4 sm:bottom-8 sm:right-6'
              : 'inset-x-3 bottom-3 justify-between'
          }`}
        >
          {!isHeroBackground && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pausar reprodução' : 'Reproduzir'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/75 text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-white hover:text-black"
              >
                {playing ? <Pause size={16} /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={restartVideo}
                aria-label="Reiniciar"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/75 text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-white/20"
              >
                <RotateCcw size={15} />
              </button>

              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Ativar som' : 'Silenciar'}
                className="flex h-10 items-center gap-1.5 rounded-full bg-black/75 px-3 text-xs font-semibold text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-white/20"
              >
                {muted ? <VolumeX size={15} /> : <Volume2 size={15} className="text-up" />}
                <span className="hidden sm:inline">{muted ? 'Mudo' : 'Som'}</span>
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {isHeroBackground && (
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Ativar som do trailer' : 'Silenciar trailer'}
                className="flex h-10 items-center gap-1.5 rounded-full bg-black/65 px-3 text-xs font-semibold text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-black/90"
              >
                {muted ? <VolumeX size={16} /> : <Volume2 size={16} className="text-up" />}
                <span className="hidden sm:inline">{muted ? 'Som' : 'Mudo'}</span>
              </button>
            )}

            {!isHeroBackground && (
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Tela cheia"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/75 text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-white/20"
              >
                <Maximize2 size={15} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
