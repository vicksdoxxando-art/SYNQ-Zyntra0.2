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
  VolumeX,
} from 'lucide-react';
import { Avatar } from '@/components/Avatar';
import { formatDuration } from '@/utils/format';
import {
  sendCallSignal,
  subscribeCallRoom,
  type CallSignalPayload,
} from '@/services/callSignaling';

export interface ActiveCallSession {
  callId: string;
  currentUserId: string;
  currentUserName: string;
  currentUserAvatar?: string;
  peerId: string;
  peerName: string;
  peerAvatar?: string;
  video: boolean;
  direction: 'outgoing' | 'incoming';
  chatId?: string;
  groupPeerIds?: string[];
}

interface CallOverlayProps {
  call: ActiveCallSession | null;
  onEnd: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
};

export function CallOverlay({ call, onEnd }: CallOverlayProps) {
  const [callSec, setCallSec] = useState(0);
  const [callStatus, setCallStatus] = useState<'calling' | 'connecting' | 'connected' | 'ended'>('calling');
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [camOn, setCamOn] = useState(call?.video ?? false);
  const [hasLocalVideo, setHasLocalVideo] = useState(false);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [peerScreenSharing, setPeerScreenSharing] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [pipMinimized, setPipMinimized] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const activePeerIdRef = useRef<string>('');
  const endedByRemoteRef = useRef(false);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  // Timer counts only once connected (or immediately if already connecting)
  useEffect(() => {
    if (!call) {
      setCallSec(0);
      setPipMinimized(false);
      setScreenSharing(false);
      setHasLocalVideo(false);
      setHasRemoteVideo(false);
      setPeerScreenSharing(false);
      setCallStatus('calling');
      return;
    }
    setCamOn(call.video);
    setCallStatus(call.direction === 'outgoing' ? 'calling' : 'connecting');
  }, [call?.callId]);

  useEffect(() => {
    if (!call || callStatus !== 'connected') return;
    const timer = window.setInterval(() => setCallSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [call?.callId, callStatus]);

  // Bind local preview video
  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    const stream = screenSharing ? screenStreamRef.current : localStreamRef.current;
    if (stream && (camOn || screenSharing) && hasLocalVideo) {
      el.srcObject = stream;
      void el.play().catch(() => undefined);
    } else {
      el.srcObject = null;
    }
  }, [camOn, screenSharing, hasLocalVideo, pipMinimized, callStatus]);

  // Bind remote video & audio streams
  useEffect(() => {
    const vidEl = remoteVideoRef.current;
    const audEl = remoteAudioRef.current;
    const remote = remoteStreamRef.current;
    if (vidEl) {
      if (remote && hasRemoteVideo) {
        vidEl.srcObject = remote;
        void vidEl.play().catch(() => undefined);
      } else {
        vidEl.srcObject = null;
      }
    }
    if (audEl) {
      if (remote) {
        audEl.srcObject = remote;
        audEl.muted = !speaker;
        void audEl.play().catch(() => undefined);
      } else {
        audEl.srcObject = null;
      }
    }
  }, [hasRemoteVideo, speaker, pipMinimized, callStatus]);

  useEffect(() => {
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    if (call && activePeerIdRef.current) {
      void sendCallSignal(
        { callId: call.callId },
        {
          type: 'call:media-state',
          callId: call.callId,
          fromId: call.currentUserId,
          toId: activePeerIdRef.current,
          camOn,
          screenSharing,
          muted,
        }
      );
    }
  }, [muted]);

  // Full WebRTC + Signaling session lifecycle
  useEffect(() => {
    if (!call) return;
    let active = true;
    endedByRemoteRef.current = false;
    pendingIceRef.current = [];
    activePeerIdRef.current = call.peerId;
    remoteStreamRef.current = new MediaStream();

    let inviteInterval: number | null = null;
    let ringTimeout: number | null = null;
    let peerAccepted = call.direction === 'incoming';

    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
    const videoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
    videoSenderRef.current = videoTransceiver.sender;

    pc.ontrack = (event) => {
      if (!active) return;
      const remote = remoteStreamRef.current || new MediaStream();
      remoteStreamRef.current = remote;
      const tracks = event.streams[0]?.getTracks() || [event.track];
      for (const track of tracks) {
        if (!remote.getTracks().some((t) => t.id === track.id)) {
          remote.addTrack(track);
        }
        if (track.kind === 'video') {
          setHasRemoteVideo(track.readyState === 'live' && !track.muted);
          track.onunmute = () => {
            if (active) setHasRemoteVideo(true);
          };
          track.onmute = () => {
            if (active) {
              const anyLive = remote.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
              if (!anyLive) setHasRemoteVideo(false);
            }
          };
          track.onended = () => {
            if (active) {
              const anyLive = remote.getVideoTracks().some((t) => t.readyState === 'live');
              setHasRemoteVideo(anyLive);
            }
          };
        }
      }
      if (remoteVideoRef.current && remote.getVideoTracks().length > 0) {
        remoteVideoRef.current.srcObject = remote;
        void remoteVideoRef.current.play().catch(() => undefined);
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remote;
        remoteAudioRef.current.muted = !speaker;
        void remoteAudioRef.current.play().catch(() => undefined);
      }
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || !active) return;
      const targetPeer = activePeerIdRef.current || call.peerId;
      void sendCallSignal(
        { callId: call.callId },
        {
          type: 'call:ice',
          callId: call.callId,
          fromId: call.currentUserId,
          toId: targetPeer,
          candidate: event.candidate.toJSON(),
        }
      );
    };

    pc.onconnectionstatechange = () => {
      if (!active) return;
      if (pc.connectionState === 'connected') {
        setCallStatus('connected');
        setMediaNotice('');
      } else if (pc.connectionState === 'failed') {
        setMediaNotice('Falha de rede na conexão WebRTC');
      }
    };

    const flushPendingIce = async () => {
      while (pendingIceRef.current.length > 0 && pc.remoteDescription) {
        const nextCand = pendingIceRef.current.shift();
        if (nextCand) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(nextCand));
          } catch {
            // ignore bad candidate
          }
        }
      }
    };

    const sendOffer = async (targetPeerId: string) => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendCallSignal(
          { callId: call.callId },
          {
            type: 'call:offer',
            callId: call.callId,
            fromId: call.currentUserId,
            toId: targetPeerId,
            sdp: offer,
          }
        );
      } catch {
        // ignore
      }
    };

    const handleSignal = async (signal: CallSignalPayload) => {
      if (!active || signal.callId !== call.callId) return;

      if (signal.type === 'call:ringing') {
        setMediaNotice('Chamando no dispositivo do contato…');
      } else if (signal.type === 'call:accept') {
        peerAccepted = true;
        activePeerIdRef.current = signal.fromId;
        if (inviteInterval) {
          window.clearInterval(inviteInterval);
          inviteInterval = null;
        }
        if (ringTimeout) {
          window.clearTimeout(ringTimeout);
          ringTimeout = null;
        }
        setCallStatus('connecting');
        setMediaNotice('Conectando áudio e vídeo…');
        await sendOffer(signal.fromId);
      } else if (signal.type === 'call:offer' && signal.sdp) {
        activePeerIdRef.current = signal.fromId;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await flushPendingIce();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendCallSignal(
            { callId: call.callId },
            {
              type: 'call:answer',
              callId: call.callId,
              fromId: call.currentUserId,
              toId: signal.fromId,
              sdp: answer,
            }
          );
          setCallStatus('connected');
          setMediaNotice('');
        } catch {
          // ignore
        }
      } else if (signal.type === 'call:answer' && signal.sdp) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await flushPendingIce();
          setCallStatus('connected');
          setMediaNotice('');
        } catch {
          // ignore
        }
      } else if (signal.type === 'call:ice' && signal.candidate) {
        if (pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } catch {
            // ignore
          }
        } else {
          pendingIceRef.current.push(signal.candidate);
        }
      } else if (signal.type === 'call:media-state') {
        setPeerScreenSharing(Boolean(signal.screenSharing));
        if (signal.camOn || signal.screenSharing) {
          const liveRemote = Boolean(
            remoteStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')
          );
          if (liveRemote) setHasRemoteVideo(true);
        } else {
          setHasRemoteVideo(false);
        }
      } else if (signal.type === 'call:reject') {
        if (!endedByRemoteRef.current) {
          endedByRemoteRef.current = true;
          setCallStatus('ended');
          setMediaNotice('Chamada recusada');
          window.setTimeout(() => {
            if (active) onEndRef.current();
          }, 900);
        }
      } else if (signal.type === 'call:end') {
        if (!endedByRemoteRef.current) {
          endedByRemoteRef.current = true;
          setCallStatus('ended');
          setMediaNotice('Chamada encerrada pelo contato');
          window.setTimeout(() => {
            if (active) onEndRef.current();
          }, 700);
        }
      }
    };

    const unsubRoom = subscribeCallRoom(call.callId, call.currentUserId, (sig) => {
      void handleSignal(sig);
    });

    const setupMediaAndSignaling = async () => {
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: call.video ? { facingMode: 'user' } : false,
          });
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = stream;
          const aTrack = stream.getAudioTracks()[0] || null;
          const vTrack = stream.getVideoTracks()[0] || null;
          if (aTrack) {
            aTrack.enabled = !muted;
            await audioTransceiver.sender.replaceTrack(aTrack).catch(() => {});
          }
          if (vTrack) {
            await videoTransceiver.sender.replaceTrack(vTrack).catch(() => {});
            setHasLocalVideo(true);
          } else {
            setHasLocalVideo(false);
          }
          setMediaNotice('');
        } else {
          setMediaNotice('Modo apenas escuta (microfone/câmera indisponíveis)');
        }
      } catch {
        // Fallback: try audio-only if camera permission failed
        if (call.video && navigator.mediaDevices?.getUserMedia) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            if (!active) {
              audioOnly.getTracks().forEach((t) => t.stop());
              return;
            }
            localStreamRef.current = audioOnly;
            const aTrack = audioOnly.getAudioTracks()[0] || null;
            if (aTrack) await audioTransceiver.sender.replaceTrack(aTrack).catch(() => {});
            setCamOn(false);
            setHasLocalVideo(false);
            setMediaNotice('Chamada de voz ativa (câmera sem permissão)');
          } catch {
            setCamOn(false);
            setHasLocalVideo(false);
            setMediaNotice('Modo escuta (sem acesso ao microfone)');
          }
        } else {
          setCamOn(false);
          setHasLocalVideo(false);
          setMediaNotice('Modo escuta (sem acesso ao microfone)');
        }
      }

      if (!active) return;

      if (call.direction === 'outgoing') {
        const recipients = call.groupPeerIds?.length
          ? call.groupPeerIds.filter((id) => id !== call.currentUserId)
          : [call.peerId];

        const sendInvites = () => {
          for (const targetId of recipients) {
            void sendCallSignal(
              { inboxUserId: targetId },
              {
                type: 'call:invite',
                callId: call.callId,
                fromId: call.currentUserId,
                fromName: call.currentUserName,
                fromAvatar: call.currentUserAvatar,
                toId: targetId,
                video: call.video,
                chatId: call.chatId,
              }
            );
          }
        };

        sendInvites();
        inviteInterval = window.setInterval(() => {
          if (!peerAccepted && active) sendInvites();
        }, 2500);

        ringTimeout = window.setTimeout(() => {
          if (!peerAccepted && active) {
            setMediaNotice('Sem resposta no momento');
            window.setTimeout(() => {
              if (active) onEndRef.current();
            }, 1200);
          }
        }, 35_000);
      } else {
        await sendCallSignal(
          { callId: call.callId },
          {
            type: 'call:accept',
            callId: call.callId,
            fromId: call.currentUserId,
            toId: call.peerId,
            video: call.video,
          }
        );
      }
    };

    void setupMediaAndSignaling();

    return () => {
      active = false;
      if (inviteInterval) window.clearInterval(inviteInterval);
      if (ringTimeout) window.clearTimeout(ringTimeout);
      if (!endedByRemoteRef.current) {
        const recipients = call.groupPeerIds?.length
          ? call.groupPeerIds.filter((id) => id !== call.currentUserId)
          : [activePeerIdRef.current || call.peerId];
        for (const targetId of recipients) {
          void sendCallSignal(
            { inboxUserId: targetId, callId: call.callId },
            {
              type: 'call:end',
              callId: call.callId,
              fromId: call.currentUserId,
              toId: targetId,
            }
          );
        }
      }
      void unsubRoom();
      pc.close();
      pcRef.current = null;
      videoSenderRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      remoteStreamRef.current = null;
      setHasLocalVideo(false);
      setHasRemoteVideo(false);
    };
  }, [call?.callId]);

  const notifyMediaState = (nextCamOn: boolean, nextScreenSharing: boolean) => {
    if (!call) return;
    void sendCallSignal(
      { callId: call.callId },
      {
        type: 'call:media-state',
        callId: call.callId,
        fromId: call.currentUserId,
        toId: activePeerIdRef.current || call.peerId,
        camOn: nextCamOn,
        screenSharing: nextScreenSharing,
        muted,
      }
    );
  };

  const handleToggleCamera = async () => {
    if (camOn) {
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = false;
      });
      if (!screenSharing) {
        await videoSenderRef.current?.replaceTrack(null).catch(() => {});
        setHasLocalVideo(false);
      }
      setCamOn(false);
      notifyMediaState(false, screenSharing);
      return;
    }

    const existingTracks =
      localStreamRef.current?.getVideoTracks().filter((t) => t.readyState === 'live') ?? [];
    if (existingTracks.length > 0) {
      existingTracks.forEach((t) => {
        t.enabled = true;
      });
      if (!screenSharing) {
        await videoSenderRef.current?.replaceTrack(existingTracks[0]).catch(() => {});
      }
      setCamOn(true);
      setHasLocalVideo(true);
      setMediaNotice('');
      notifyMediaState(true, screenSharing);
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
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream([vidTrack]);
      } else {
        localStreamRef.current.addTrack(vidTrack);
      }
      if (!screenSharing) {
        await videoSenderRef.current?.replaceTrack(vidTrack).catch(() => {});
      }
      setCamOn(true);
      setHasLocalVideo(true);
      setMediaNotice('');
      notifyMediaState(true, screenSharing);
    } catch {
      setCamOn(false);
      setHasLocalVideo(false);
      setMediaNotice('Permissão de câmera negada');
    }
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      const camTrack =
        camOn
          ? localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live' && t.enabled) ||
            null
          : null;
      await videoSenderRef.current?.replaceTrack(camTrack).catch(() => {});
      setHasLocalVideo(Boolean(camTrack));
      setMediaNotice('');
      notifyMediaState(camOn, false);
      return;
    }

    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        setMediaNotice('Compartilhamento de tela indisponível neste aparelho');
        return;
      }
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const displayTrack = displayStream.getVideoTracks()[0];
      if (!displayTrack) return;

      screenStreamRef.current = displayStream;
      await videoSenderRef.current?.replaceTrack(displayTrack).catch(() => {});
      setScreenSharing(true);
      setHasLocalVideo(true);
      setMediaNotice('Compartilhando sua tela ao vivo');
      notifyMediaState(camOn, true);

      displayTrack.addEventListener('ended', () => {
        screenStreamRef.current = null;
        setScreenSharing(false);
        const camTrack =
          camOn
            ? localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live' && t.enabled) ||
              null
            : null;
        void videoSenderRef.current?.replaceTrack(camTrack).catch(() => {});
        setHasLocalVideo(Boolean(camTrack));
        setMediaNotice('');
        notifyMediaState(camOn, false);
      });
    } catch {
      setMediaNotice('Compartilhamento de tela cancelado');
    }
  };

  if (!call) return null;

  const showLocalPip = (camOn || screenSharing) && hasLocalVideo;
  const statusLabel =
    callStatus === 'calling'
      ? 'Chamando…'
      : callStatus === 'connecting'
        ? 'Conectando…'
        : callStatus === 'ended'
          ? 'Encerrada'
          : formatDuration(callSec);

  // Hidden audio element so remote voice plays cleanly even if remote camera is off
  const audioEl = <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />;

  if (pipMinimized) {
    return (
      <div className="fixed bottom-20 right-4 z-50 w-44 overflow-hidden rounded-2xl bg-surface-1 shadow-2xl hairline">
        {audioEl}
        <div className="relative h-28 w-full bg-black">
          {hasRemoteVideo ? (
            <video
              ref={remoteVideoRef}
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
              {statusLabel}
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
      {audioEl}
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-up">
            {peerScreenSharing
              ? `${call.peerName} está compartilhando tela`
              : screenSharing
                ? 'Compartilhamento de Tela Ativo'
                : hasRemoteVideo || showLocalPip
                  ? 'Chamada de Vídeo Ao Vivo'
                  : 'Chamada de Voz Ao Vivo'}
          </p>
          <h2 className="mt-1 text-xl font-bold text-white">{call.peerName}</h2>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-text-2">{statusLabel}</p>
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

      {/* Área Principal: Vídeo / Tela Remota + PiP Local */}
      <div className="relative my-4 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl bg-[#0F0F13] hairline">
        {hasRemoteVideo ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-contain bg-black"
          />
        ) : (
          <div className="flex flex-col items-center gap-4 p-6 text-center">
            <Avatar name={call.peerName} src={call.peerAvatar} size={116} ring speaking={callStatus === 'connected'} />
            <span className="rounded-full bg-white/[0.06] px-3.5 py-1 text-xs font-medium text-text-2 hairline">
              {callStatus === 'calling'
                ? `Chamando ${call.peerName}…`
                : callStatus === 'connecting'
                  ? 'Estabelecendo conexão…'
                  : 'Câmera do contato desligada'}
            </span>
          </div>
        )}

        {/* Mini-visualização da sua câmera ou tela compartilhada */}
        {showLocalPip && (
          <div className="absolute right-3 top-3 h-36 w-24 overflow-hidden rounded-2xl border border-white/20 bg-black shadow-xl">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
            <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-medium text-white">
              {screenSharing ? 'Sua tela' : 'Você'}
            </span>
          </div>
        )}

        {mediaNotice && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/80 px-3 py-1 text-[11px] text-text-2 whitespace-nowrap">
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
          onClick={() => void handleToggleCamera()}
          aria-label={camOn ? 'Desligar câmera' : 'Ligar câmera'}
          className={`flex h-13 w-13 items-center justify-center rounded-full hairline transition ${
            !camOn ? 'bg-surface-2 text-text-3' : 'bg-white text-black'
          }`}
        >
          {camOn ? <Video size={20} /> : <VideoOff size={20} />}
        </button>

        <button
          type="button"
          onClick={() => void toggleScreenShare()}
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
          {speaker ? <Volume2 size={20} /> : <VolumeX size={20} />}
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
