import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { Avatar } from '@/components/Avatar';
import { formatDuration } from '@/utils/format';

export interface ActiveCallSession {
  peerName: string;
  peerAvatar?: string;
  video: boolean;
}

interface CallOverlayProps {
  call: ActiveCallSession | null;
  onEnd: () => void;
}

export function CallOverlay({ call, onEnd }: CallOverlayProps) {
  const [callSec, setCallSec] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [camOn, setCamOn] = useState(call?.video ?? false);
  const [hasLiveVideo, setHasLiveVideo] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [pipMinimized, setPipMinimized] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!call) {
      setCallSec(0);
      setPipMinimized(false);
      setScreenSharing(false);
      setHasLiveVideo(false);
      return;
    }
    setCamOn(call.video);
    const timer = window.setInterval(() => setCallSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [call]);

  // Aquisição inicial de câmera e áudio
  useEffect(() => {
    if (!call) return;
    let active = true;

    const startMedia = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setHasLiveVideo(false);
          setMediaNotice('Câmera/microfone indisponíveis neste navegador');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: call.video ? { facingMode: 'user' } : false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const liveVid = stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);
        setHasLiveVideo(liveVid);
        setMediaNotice('');
      } catch {
        setHasLiveVideo(false);
        setCamOn(false);
        setMediaNotice('Chamada de voz ativa (sem acesso à câmera)');
      }
    };

    void startMedia();

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setHasLiveVideo(false);
    };
  }, [call]);

  // Vincula o stream ativo sempre que o <video> for montado
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const activeStream = screenSharing ? screenStreamRef.current : streamRef.current;
    if (activeStream && (camOn || screenSharing) && hasLiveVideo) {
      el.srcObject = activeStream;
      void el.play().catch(() => undefined);
    } else {
      el.srcObject = null;
    }
  }, [camOn, screenSharing, hasLiveVideo, pipMinimized]);

  useEffect(() => {
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
  }, [muted]);

  const handleToggleCamera = async () => {
    if (camOn) {
      streamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = false;
      });
      setCamOn(false);
      if (!screenSharing) setHasLiveVideo(false);
      return;
    }

    const existingTracks = streamRef.current?.getVideoTracks().filter((t) => t.readyState === 'live') ?? [];
    if (existingTracks.length > 0) {
      existingTracks.forEach((t) => {
        t.enabled = true;
      });
      setCamOn(true);
      setHasLiveVideo(true);
      setMediaNotice('');
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNotice('Câmera não suportada neste dispositivo');
        return;
      }
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      });
      const vidTrack = camStream.getVideoTracks()[0];
      if (!vidTrack) {
        setMediaNotice('Nenhuma câmera encontrada');
        return;
      }
      if (!streamRef.current) {
        streamRef.current = new MediaStream([vidTrack]);
      } else {
        streamRef.current.addTrack(vidTrack);
      }
      setCamOn(true);
      setHasLiveVideo(true);
      setMediaNotice('');
    } catch {
      setCamOn(false);
      setHasLiveVideo(false);
      setMediaNotice('Permissão de câmera negada');
    }
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      const camLive = Boolean(
        camOn && streamRef.current?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
      );
      setHasLiveVideo(camLive);
      return;
    }

    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        setMediaNotice('Compartilhamento de tela indisponível neste aparelho');
        return;
      }
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
      screenStreamRef.current = displayStream;
      setScreenSharing(true);
      setHasLiveVideo(true);
      setMediaNotice('Compartilhamento de tela ao vivo');
      displayStream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenSharing(false);
        const camLive = Boolean(
          camOn && streamRef.current?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
        );
        setHasLiveVideo(camLive);
      });
    } catch {
      setMediaNotice('Compartilhamento de tela cancelado');
    }
  };

  if (!call) return null;

  const showLiveVideo = (camOn || screenSharing) && hasLiveVideo;

  // Mini-Player Flutuante (Picture-in-Picture)
  if (pipMinimized) {
    return (
      <div className="fixed bottom-20 right-4 z-50 w-44 overflow-hidden rounded-2xl bg-surface-1 shadow-2xl hairline">
        <div className="relative h-28 w-full bg-black">
          {showLiveVideo ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#0F0F13]">
              <Avatar name={call.peerName} src={call.peerAvatar} size={52} ring speaking={!muted} />
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/90 to-transparent px-2.5 py-1.5">
            <span className="truncate font-mono text-[10px] text-white tabular-nums">
              {formatDuration(callSec)}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPipMinimized(false)}
                aria-label="Expandir chamada"
                className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-white"
              >
                <Maximize2 size={11} />
              </button>
              <button
                type="button"
                onClick={onEnd}
                aria-label="Encerrar chamada"
                className="flex h-6 w-6 items-center justify-center rounded-full bg-down text-white"
              >
                <PhoneOff size={11} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 mx-auto flex w-full max-w-md flex-col justify-between bg-[#0B0B0D]/95 px-5 py-8 backdrop-blur-xl">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-up">
            {screenSharing
              ? 'Compartilhamento de Tela Ativo'
              : showLiveVideo
                ? 'Chamada de Vídeo Criptografada'
                : 'Chamada de Voz Criptografada'}
          </p>
          <h2 className="mt-1 text-xl font-bold text-white">{call.peerName}</h2>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-text-2">
            {formatDuration(callSec)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setPipMinimized(true)}
          aria-label="Minimizar chamada"
          className="flex h-10 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-xs font-medium text-white hairline hover:bg-surface-3"
        >
          <Minimize2 size={14} />
          Mini-Player
        </button>
      </div>

      {/* Área da Câmera / Avatar quando câmera estiver desligada */}
      <div className="relative my-4 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl bg-[#0F0F13] hairline">
        {showLiveVideo ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex flex-col items-center gap-4 p-6 text-center">
            <Avatar name={call.peerName} src={call.peerAvatar} size={116} ring speaking={!muted} />
            <span className="rounded-full bg-white/[0.06] px-3.5 py-1 text-xs font-medium text-text-2 hairline">
              Câmera desligada
            </span>
          </div>
        )}

        {mediaNotice && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-[11px] text-text-2 whitespace-nowrap">
            {mediaNotice}
          </div>
        )}
      </div>

      {/* Controles da Chamada */}
      <div className="flex items-center justify-center gap-3.5">
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? 'Ativar microfone' : 'Silenciar microfone'}
          className={`flex h-13 w-13 items-center justify-center rounded-full hairline transition ${
            muted ? 'bg-white text-black' : 'bg-surface-2 text-white'
          }`}
        >
          {muted ? <MicOff size={20} /> : <Mic size={20} />}
        </button>

        <button
          type="button"
          onClick={handleToggleCamera}
          aria-label={camOn ? 'Desligar câmera' : 'Ligar câmera'}
          className={`flex h-13 w-13 items-center justify-center rounded-full hairline transition ${
            !camOn ? 'bg-surface-2 text-text-3' : 'bg-white text-black'
          }`}
        >
          {camOn ? <Video size={20} /> : <VideoOff size={20} />}
        </button>

        <button
          type="button"
          onClick={toggleScreenShare}
          aria-label={screenSharing ? 'Parar compartilhamento' : 'Compartilhar tela'}
          className={`flex h-13 w-13 items-center justify-center rounded-full hairline transition ${
            screenSharing ? 'bg-up text-black' : 'bg-surface-2 text-white'
          }`}
        >
          {screenSharing ? <MonitorOff size={20} /> : <Monitor size={20} />}
        </button>

        <button
          type="button"
          onClick={() => setSpeaker((s) => !s)}
          aria-label="Alternar viva-voz"
          className={`flex h-13 w-13 items-center justify-center rounded-full hairline transition ${
            speaker ? 'bg-surface-2 text-white' : 'bg-surface-1 text-text-3'
          }`}
        >
          <Volume2 size={20} />
        </button>

        <button
          type="button"
          onClick={onEnd}
          aria-label="Encerrar chamada"
          className="flex h-13 w-13 items-center justify-center rounded-full bg-down text-white transition active:scale-95"
        >
          <PhoneOff size={20} />
        </button>
      </div>
    </div>
  );
}
