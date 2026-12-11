import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Avatar } from '@/components/Avatar';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { formatDuration } from '@/utils/format';
import {
  sendCallSignal,
  subscribeCallRoom,
  waitForCallRoomReady,
  type CallSignalPayload,
} from '@/services/callSignaling';
import {
  bindAndPlayRemoteCallAudio,
  clearRemoteCallAudio,
  unlockCallAudioInGesture,
} from '@/utils/callAudio';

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

function getRtcConfiguration(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ];

  const turnUrl = String(import.meta.env.VITE_TURN_URL || '').trim();
  const turnUser = String(import.meta.env.VITE_TURN_USER || '').trim();
  const turnPass = String(import.meta.env.VITE_TURN_PASS || '').trim();

  if (turnUrl) {
    const urls = turnUrl.includes(',')
      ? turnUrl
          .split(',')
          .map((u) => u.trim())
          .filter(Boolean)
      : turnUrl;
    iceServers.push({
      urls,
      ...(turnUser ? { username: turnUser } : {}),
      ...(turnPass ? { credential: turnPass } : {}),
    });
  }

  return {
    iceServers,
    iceCandidatePoolSize: 6,
  };
}

function getAudioConstraints(): MediaTrackConstraints {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };
}

export function CallOverlay({ call, onEnd }: CallOverlayProps) {
  const [callSec, setCallSec] = useState(0);
  const [callStatus, setCallStatus] = useState<'calling' | 'connecting' | 'connected' | 'ended'>('calling');
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [camOn, setCamOn] = useState(call?.video ?? false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [hasLocalVideo, setHasLocalVideo] = useState(false);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [peerScreenSharing, setPeerScreenSharing] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [pipMinimized, setPipMinimized] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const audioSenderRef = useRef<RTCRtpSender | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remoteVideoStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const activePeerIdRef = useRef<string>('');
  const endedByRemoteRef = useRef(false);
  const initialSignalingReadyRef = useRef(false);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const renegotiateRef = useRef<(() => Promise<void>) | null>(null);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  const canScreenShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';

  const resumeRemoteAudio = () => {
    unlockCallAudioInGesture();
    const remoteAud = remoteAudioStreamRef.current;
    if (!remoteAud || remoteAud.getAudioTracks().length === 0) return;
    void bindAndPlayRemoteCallAudio(remoteAud, speaker).then((ok) => {
      setAudioBlocked(!ok);
    });
  };

  useEffect(() => {
    if (!call) {
      setCallSec(0);
      setPipMinimized(false);
      setScreenSharing(false);
      setHasLocalVideo(false);
      setHasRemoteVideo(false);
      setPeerScreenSharing(false);
      setAudioBlocked(false);
      setMediaNotice('');
      setCallStatus('calling');
      clearRemoteCallAudio();
      return;
    }
    setCamOn(call.video);
    setFacingMode('user');
    setAudioBlocked(false);
    setMediaNotice('');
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

  // Bind remote video & audio streams separately so mobile/WebView audio never conflicts with muted <video>
  useEffect(() => {
    const vidEl = remoteVideoRef.current;
    const remoteVid = remoteVideoStreamRef.current;
    const remoteAud = remoteAudioStreamRef.current;

    if (vidEl) {
      if (remoteVid && hasRemoteVideo) {
        vidEl.srcObject = remoteVid;
        void vidEl.play().catch(() => undefined);
      } else {
        vidEl.srcObject = null;
      }
    }
    if (remoteAud && remoteAud.getAudioTracks().length > 0) {
      void bindAndPlayRemoteCallAudio(remoteAud, speaker).then((ok) => {
        setAudioBlocked(!ok);
      });
    }
  }, [hasRemoteVideo, speaker, pipMinimized, callStatus]);

  // Sync mute state locally & to remote peer
  useEffect(() => {
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    if (call && activePeerIdRef.current) {
      const targetPeer = activePeerIdRef.current;
      void sendCallSignal(
        { inboxUserId: targetPeer, callId: call.callId },
        {
          type: 'call:media-state',
          callId: call.callId,
          fromId: call.currentUserId,
          toId: targetPeer,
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
    initialSignalingReadyRef.current = false;
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    pendingIceRef.current = [];
    activePeerIdRef.current = call.peerId;
    remoteVideoStreamRef.current = new MediaStream();
    remoteAudioStreamRef.current = new MediaStream();

    let inviteInterval: number | null = null;
    let ringTimeout: number | null = null;
    let iceReconnectTimer: number | null = null;
    let peerAccepted = call.direction === 'incoming';
    let initialOfferSent = false;
    const isPolite = call.currentUserId < call.peerId;

    let resolveLocalMediaReady!: () => void;
    const localMediaReadyPromise = new Promise<void>((res) => {
      resolveLocalMediaReady = res;
    });

    const pc = new RTCPeerConnection(getRtcConfiguration());
    pcRef.current = pc;

    const bindLocalTracksToPc = async (stream: MediaStream | null) => {
      if (!stream) return;
      const aTrack = stream.getAudioTracks()[0] || null;
      const vTrack = stream.getVideoTracks()[0] || null;

      if (aTrack) {
        aTrack.enabled = !muted;
        if (!audioSenderRef.current) {
          const existingAudioSender = pc
            .getSenders()
            .find((s) => s.track?.kind === 'audio');
          if (existingAudioSender) {
            audioSenderRef.current = existingAudioSender;
          } else {
            const audioTrans = pc
              .getTransceivers()
              .find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio');
            if (audioTrans) {
              if (audioTrans.direction === 'recvonly' || audioTrans.direction === 'inactive') {
                audioTrans.direction = 'sendrecv';
              }
              audioSenderRef.current = audioTrans.sender;
            } else {
              // Call addTrack strictly before createOffer/createAnswer to avoid recvonly SDP
              audioSenderRef.current = pc.addTrack(aTrack, stream);
            }
          }
        }
        if (audioSenderRef.current && audioSenderRef.current.track !== aTrack) {
          await audioSenderRef.current.replaceTrack(aTrack).catch(() => {});
        }
      }

      if (vTrack) {
        if (!videoSenderRef.current) {
          const existingVideoSender = pc
            .getSenders()
            .find((s) => s.track?.kind === 'video');
          if (existingVideoSender) {
            videoSenderRef.current = existingVideoSender;
          } else {
            const videoTrans = pc
              .getTransceivers()
              .find((t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video');
            if (videoTrans) {
              if (videoTrans.direction === 'recvonly' || videoTrans.direction === 'inactive') {
                videoTrans.direction = 'sendrecv';
              }
              videoSenderRef.current = videoTrans.sender;
            } else {
              videoSenderRef.current = pc.addTrack(vTrack, stream);
            }
          }
        }
        if (videoSenderRef.current && videoSenderRef.current.track !== vTrack) {
          await videoSenderRef.current.replaceTrack(vTrack).catch(() => {});
        }
        setHasLocalVideo(true);
      } else {
        setHasLocalVideo(false);
      }

      // Guarantee no active audio/video transceiver stays recvonly when local tracks are bound
      for (const transceiver of pc.getTransceivers()) {
        if (transceiver.sender.track && transceiver.direction === 'recvonly') {
          transceiver.direction = 'sendrecv';
        }
      }
    };

    const attachRemoteStreams = () => {
      const remoteVid = remoteVideoStreamRef.current || new MediaStream();
      const remoteAud = remoteAudioStreamRef.current || new MediaStream();
      remoteVideoStreamRef.current = remoteVid;
      remoteAudioStreamRef.current = remoteAud;

      // Also inspect receivers directly in case ontrack fired before stream container initialized
      for (const receiver of pc.getReceivers()) {
        const track = receiver.track;
        if (!track || track.readyState === 'ended') continue;
        if (track.kind === 'audio' && !remoteAud.getTracks().some((t) => t.id === track.id)) {
          remoteAud.addTrack(track);
        } else if (track.kind === 'video' && !remoteVid.getTracks().some((t) => t.id === track.id)) {
          remoteVid.addTrack(track);
        }
      }

      if (remoteVideoRef.current && remoteVid.getVideoTracks().length > 0) {
        remoteVideoRef.current.srcObject = remoteVid;
        void remoteVideoRef.current.play().catch(() => undefined);
      }
      if (remoteAud.getAudioTracks().length > 0) {
        void bindAndPlayRemoteCallAudio(remoteAud, speaker).then((ok) => {
          if (active) setAudioBlocked(!ok);
        });
      }
    };

    pc.ontrack = (event) => {
      if (!active) return;
      const remoteVid = remoteVideoStreamRef.current || new MediaStream();
      const remoteAud = remoteAudioStreamRef.current || new MediaStream();
      remoteVideoStreamRef.current = remoteVid;
      remoteAudioStreamRef.current = remoteAud;

      const tracks = event.streams[0]?.getTracks() || [event.track];
      for (const track of tracks) {
        if (track.kind === 'audio') {
          if (!remoteAud.getTracks().some((t) => t.id === track.id)) {
            remoteAud.addTrack(track);
          }
          track.enabled = true;
        } else if (track.kind === 'video') {
          if (!remoteVid.getTracks().some((t) => t.id === track.id)) {
            remoteVid.addTrack(track);
          }
          setHasRemoteVideo(track.readyState === 'live' && !track.muted);
          track.onunmute = () => {
            if (active) {
              setHasRemoteVideo(true);
              attachRemoteStreams();
            }
          };
          track.onmute = () => {
            if (active) {
              const anyLive = remoteVid.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
              if (!anyLive) setHasRemoteVideo(false);
            }
          };
          track.onended = () => {
            if (active) {
              const anyLive = remoteVid.getVideoTracks().some((t) => t.readyState === 'live');
              setHasRemoteVideo(anyLive);
            }
          };
        }
      }
      attachRemoteStreams();
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || !active) return;
      const targetPeer = activePeerIdRef.current || call.peerId;
      void sendCallSignal(
        { inboxUserId: targetPeer, callId: call.callId },
        {
          type: 'call:ice',
          callId: call.callId,
          fromId: call.currentUserId,
          toId: targetPeer,
          candidate: event.candidate.toJSON(),
        }
      );
    };

    const markPeerConnected = () => {
      if (!active) return;
      if (iceReconnectTimer) {
        window.clearTimeout(iceReconnectTimer);
        iceReconnectTimer = null;
      }
      setCallStatus('connected');
      setMediaNotice('');
      attachRemoteStreams();
    };

    pc.oniceconnectionstatechange = () => {
      if (!active) return;
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        markPeerConnected();
      } else if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
        setMediaNotice('Reconectando rede WebRTC…');
        try {
          pc.restartIce();
        } catch {
          // ignore
        }
      }
    };

    pc.onconnectionstatechange = () => {
      if (!active) return;
      if (pc.connectionState === 'connected') {
        markPeerConnected();
      } else if (pc.connectionState === 'failed') {
        setMediaNotice('Reconectando rede WebRTC…');
        try {
          pc.restartIce();
        } catch {
          // ignore
        }
      }
    };

    const flushPendingIce = async () => {
      while (pendingIceRef.current.length > 0 && pc.remoteDescription) {
        const nextCand = pendingIceRef.current.shift();
        if (nextCand) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(nextCand));
          } catch {
            // ignore
          }
        }
      }
    };

    const sendOffer = async (targetPeerId: string) => {
      if (makingOfferRef.current) return;
      makingOfferRef.current = true;
      try {
        await localMediaReadyPromise;
        await bindLocalTracksToPc(localStreamRef.current);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (pc.localDescription) {
          await sendCallSignal(
            { inboxUserId: targetPeerId, callId: call.callId },
            {
              type: 'call:offer',
              callId: call.callId,
              fromId: call.currentUserId,
              toId: targetPeerId,
              sdp: pc.localDescription.toJSON(),
            }
          );
        }
      } catch {
        // ignore
      } finally {
        makingOfferRef.current = false;
      }
    };

    renegotiateRef.current = async () => {
      if (!active || !initialSignalingReadyRef.current) return;
      const targetPeer = activePeerIdRef.current || call.peerId;
      await sendOffer(targetPeer);
    };

    pc.onnegotiationneeded = () => {
      if (!active || !initialSignalingReadyRef.current) return;
      void renegotiateRef.current?.();
    };

    let acceptRetryInterval: number | null = null;
    let receivedOffer = false;

    const startIceWatchdog = () => {
      if (iceReconnectTimer) window.clearTimeout(iceReconnectTimer);
      iceReconnectTimer = window.setTimeout(() => {
        if (!active) return;
        if (pc.connectionState !== 'connected' && pc.iceConnectionState !== 'connected' && pc.iceConnectionState !== 'completed') {
          setMediaNotice('Rede lenta, tentando restabelecer mídia…');
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
      }, 12_000);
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
        if (pc.signalingState === 'stable' && initialSignalingReadyRef.current) {
          return;
        }
        setCallStatus('connecting');
        setMediaNotice('Conectando áudio e vídeo…');
        if (initialOfferSent && pc.signalingState === 'have-local-offer' && pc.localDescription) {
          // Resend cached offer without regenerating competing m-lines on retry accept packets
          await sendCallSignal(
            { inboxUserId: signal.fromId, callId: call.callId },
            {
              type: 'call:offer',
              callId: call.callId,
              fromId: call.currentUserId,
              toId: signal.fromId,
              sdp: pc.localDescription.toJSON(),
            }
          );
          return;
        }
        initialOfferSent = true;
        await sendOffer(signal.fromId);
        startIceWatchdog();
      } else if (signal.type === 'call:offer' && signal.sdp) {
        receivedOffer = true;
        if (acceptRetryInterval) {
          window.clearInterval(acceptRetryInterval);
          acceptRetryInterval = null;
        }
        activePeerIdRef.current = signal.fromId;
        const offerCollision = makingOfferRef.current || pc.signalingState !== 'stable';
        ignoreOfferRef.current = !isPolite && offerCollision;
        if (ignoreOfferRef.current) return;

        try {
          // Capture local media and attach pc.addTrack strictly before setRemoteDescription / createAnswer
          await localMediaReadyPromise;
          if (!active) return;
          if (offerCollision) {
            await pc.setLocalDescription({ type: 'rollback' });
          }
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await bindLocalTracksToPc(localStreamRef.current);
          await flushPendingIce();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            await sendCallSignal(
              { inboxUserId: signal.fromId, callId: call.callId },
              {
                type: 'call:answer',
                callId: call.callId,
                fromId: call.currentUserId,
                toId: signal.fromId,
                sdp: pc.localDescription.toJSON(),
              }
            );
          }
          initialSignalingReadyRef.current = true;
          setCallStatus((prev) =>
            pc.connectionState === 'connected' ||
            pc.iceConnectionState === 'connected' ||
            pc.iceConnectionState === 'completed'
              ? 'connected'
              : prev === 'ended'
                ? 'ended'
                : 'connecting'
          );
          if (pc.connectionState !== 'connected' && pc.iceConnectionState !== 'connected') {
            setMediaNotice('Estabelecendo mídia…');
            startIceWatchdog();
          } else {
            markPeerConnected();
          }
        } catch {
          // ignore
        }
      } else if (signal.type === 'call:answer' && signal.sdp) {
        try {
          if (pc.signalingState !== 'stable') {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            await flushPendingIce();
          }
          initialSignalingReadyRef.current = true;
          if (
            pc.connectionState === 'connected' ||
            pc.iceConnectionState === 'connected' ||
            pc.iceConnectionState === 'completed'
          ) {
            markPeerConnected();
          } else {
            setCallStatus('connecting');
            setMediaNotice('Estabelecendo mídia…');
            startIceWatchdog();
          }
        } catch {
          // ignore
        }
      } else if (signal.type === 'call:ice' && signal.candidate) {
        if (ignoreOfferRef.current) return;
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
            remoteVideoStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live') ||
              pc.getReceivers().some((r) => r.track?.kind === 'video' && r.track.readyState === 'live')
          );
          if (liveRemote) {
            setHasRemoteVideo(true);
            attachRemoteStreams();
          }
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
            audio: getAudioConstraints(),
            video: call.video ? { facingMode: 'user' } : false,
          });
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = stream;
          await bindLocalTracksToPc(stream);
          setMediaNotice('');
        } else {
          setMediaNotice('Modo apenas escuta (microfone/câmera indisponíveis)');
        }
      } catch {
        if (call.video && navigator.mediaDevices?.getUserMedia) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: getAudioConstraints(),
              video: false,
            });
            if (!active) {
              audioOnly.getTracks().forEach((t) => t.stop());
              return;
            }
            localStreamRef.current = audioOnly;
            await bindLocalTracksToPc(audioOnly);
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
      } finally {
        resolveLocalMediaReady();
      }

      if (!active) return;

      // Ensure Realtime room subscription is joined before exchanging invite/accept/SDP
      await waitForCallRoomReady(call.callId);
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
        const sendAcceptSignal = () =>
          sendCallSignal(
            { inboxUserId: call.peerId, callId: call.callId },
            {
              type: 'call:accept',
              callId: call.callId,
              fromId: call.currentUserId,
              toId: call.peerId,
              video: call.video,
            }
          );

        await sendAcceptSignal();
        let retries = 0;
        acceptRetryInterval = window.setInterval(() => {
          if (!active || receivedOffer || retries >= 6) {
            if (acceptRetryInterval) {
              window.clearInterval(acceptRetryInterval);
              acceptRetryInterval = null;
            }
            return;
          }
          retries += 1;
          void sendAcceptSignal();
        }, 1500);
      }
    };

    void setupMediaAndSignaling();

    return () => {
      active = false;
      initialSignalingReadyRef.current = false;
      renegotiateRef.current = null;
      if (inviteInterval) window.clearInterval(inviteInterval);
      if (acceptRetryInterval) window.clearInterval(acceptRetryInterval);
      if (ringTimeout) window.clearTimeout(ringTimeout);
      if (iceReconnectTimer) window.clearTimeout(iceReconnectTimer);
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
      audioSenderRef.current = null;
      videoSenderRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      remoteVideoStreamRef.current = null;
      remoteAudioStreamRef.current = null;
      clearRemoteCallAudio();
      setHasLocalVideo(false);
      setHasRemoteVideo(false);
    };
  }, [call?.callId]);

  const notifyMediaState = (nextCamOn: boolean, nextScreenSharing: boolean) => {
    if (!call) return;
    const targetPeer = activePeerIdRef.current || call.peerId;
    void sendCallSignal(
      { inboxUserId: targetPeer, callId: call.callId },
      {
        type: 'call:media-state',
        callId: call.callId,
        fromId: call.currentUserId,
        toId: targetPeer,
        camOn: nextCamOn,
        screenSharing: nextScreenSharing,
        muted,
      }
    );
  };

  const replaceVideoTrackAndRenegotiate = async (track: MediaStreamTrack | null, stream?: MediaStream) => {
    const pc = pcRef.current;
    let sender = videoSenderRef.current;
    if (!sender && pc) {
      const existingTrans = pc
        .getTransceivers()
        .find((t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video');
      if (existingTrans) {
        if (existingTrans.direction === 'recvonly' || existingTrans.direction === 'inactive') {
          existingTrans.direction = 'sendrecv';
        }
        sender = existingTrans.sender;
        videoSenderRef.current = sender;
      } else if (track) {
        const created = pc.addTransceiver('video', { direction: 'sendrecv' });
        sender = created.sender;
        videoSenderRef.current = sender;
      }
    }
    if (!sender) return;
    await sender.replaceTrack(track).catch(() => {});
    if (track && stream) {
      try {
        (sender as RTCRtpSender & { setStreams?: (...streams: MediaStream[]) => void }).setStreams?.(stream);
      } catch {
        // unsupported in Safari
      }
    }
    if (track) {
      await renegotiateRef.current?.();
    }
  };

  const handleToggleCamera = async () => {
    resumeRemoteAudio();
    if (camOn) {
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = false;
      });
      if (!screenSharing) {
        await replaceVideoTrackAndRenegotiate(null);
        setHasLocalVideo(false);
      }
      setCamOn(false);
      notifyMediaState(false, screenSharing);
      return;
    }

    const existingTracks =
      localStreamRef.current?.getVideoTracks().filter((t) => t.readyState === 'live') ?? [];
    if (existingTracks.length > 0 && localStreamRef.current) {
      existingTracks.forEach((t) => {
        t.enabled = true;
      });
      if (!screenSharing) {
        await replaceVideoTrackAndRenegotiate(existingTracks[0], localStreamRef.current);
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
        video: { facingMode },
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
        await replaceVideoTrackAndRenegotiate(vidTrack, localStreamRef.current);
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

  const handleFlipCamera = async () => {
    if (!camOn || screenSharing || !navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
        audio: false,
      });
      const nextTrack = nextStream.getVideoTracks()[0];
      if (!nextTrack) return;

      const oldTracks = localStreamRef.current?.getVideoTracks() ?? [];
      oldTracks.forEach((t) => {
        t.stop();
        localStreamRef.current?.removeTrack(t);
      });
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream([nextTrack]);
      } else {
        localStreamRef.current.addTrack(nextTrack);
      }
      await replaceVideoTrackAndRenegotiate(nextTrack, localStreamRef.current);
      setFacingMode(nextFacing);
      setHasLocalVideo(true);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    } catch {
      setMediaNotice('Não foi possível alternar a câmera neste aparelho');
    }
  };

  const toggleScreenShare = async () => {
    resumeRemoteAudio();
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      const camTrack =
        camOn
          ? localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live' && t.enabled) ||
            null
          : null;
      await replaceVideoTrackAndRenegotiate(camTrack, localStreamRef.current || undefined);
      setHasLocalVideo(Boolean(camTrack));
      setMediaNotice('');
      notifyMediaState(camOn, false);
      return;
    }

    if (!canScreenShare) {
      setMediaNotice('Compartilhar tela não é suportado pelo navegador deste celular/iOS');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const displayTrack = displayStream.getVideoTracks()[0];
      if (!displayTrack) return;

      screenStreamRef.current = displayStream;
      await replaceVideoTrackAndRenegotiate(displayTrack, displayStream);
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
        void replaceVideoTrackAndRenegotiate(camTrack, localStreamRef.current || undefined);
        setHasLocalVideo(Boolean(camTrack));
        setMediaNotice('');
        notifyMediaState(camOn, false);
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotSupportedError') {
        setMediaNotice('Compartilhamento de tela indisponível neste navegador');
      } else {
        setMediaNotice('Compartilhamento de tela cancelado');
      }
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

  if (pipMinimized) {
    return (
      <div className="fixed bottom-20 right-4 z-50 w-44 overflow-hidden rounded-2xl bg-surface-1 shadow-2xl hairline">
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
                onClick={() => {
                  resumeRemoteAudio();
                  setPipMinimized(false);
                }}
                aria-label="Expandir chamada"
                className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-white"
              >
                <AnimatedIcon icon={Maximize2} size={11} />
              </button>
              <button
                type="button"
                onClick={() => {
                  clearRemoteCallAudio();
                  onEnd();
                }}
                aria-label="Encerrar chamada"
                className="flex h-6 w-6 items-center justify-center rounded-full bg-down text-white"
              >
                <AnimatedIcon icon={PhoneOff} size={11} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={resumeRemoteAudio}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xl"
    >
      <div className="flex h-full w-full max-w-md flex-col justify-between bg-[#0B0B0D]/95 px-5 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:h-[90dvh] md:max-w-3xl md:rounded-3xl md:border md:border-white/10 md:px-8 md:py-7">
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
            <p className="mt-0.5 font-mono text-xs tabular-nums text-white/75">{statusLabel}</p>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPipMinimized(true);
            }}
            aria-label="Minimizar chamada"
            className="flex h-10 items-center gap-1.5 rounded-full border border-white/15 bg-white/15 px-3 text-xs font-medium text-white backdrop-blur-md transition hover:bg-white/25"
          >
            <AnimatedIcon icon={Minimize2} size={14} />
            Mini-Player
          </button>
        </div>

        {/* Área Principal: Vídeo / Tela Remota + PiP Local */}
        <div className="relative my-4 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border border-white/10 bg-[#0F0F13]">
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
              <span className="rounded-full border border-white/10 bg-white/[0.08] px-3.5 py-1 text-xs font-medium text-white/75">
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
            <div className="absolute right-3 top-3 h-36 w-24 overflow-hidden rounded-2xl border border-white/20 bg-black shadow-xl md:h-44 md:w-32">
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

          {audioBlocked && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resumeRemoteAudio();
              }}
              className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-up px-4 py-2 text-xs font-bold text-[#132133] shadow-xl"
            >
              <Volume2 size={14} />
              Toque para ativar o áudio
            </button>
          )}

          {mediaNotice && (
            <div className="absolute bottom-3 left-1/2 max-w-[90%] -translate-x-1/2 truncate rounded-full bg-black/80 px-3.5 py-1 text-[11px] text-white/75">
              {mediaNotice}
            </div>
          )}
        </div>

        {/* Controles da Chamada */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              resumeRemoteAudio();
              setMuted((m) => !m);
            }}
            aria-label={muted ? 'Ativar microfone' : 'Silenciar microfone'}
            className={`flex h-12 w-12 items-center justify-center rounded-full border border-white/15 transition md:h-13 md:w-13 ${
              muted ? 'bg-white text-[#132133]' : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            <AnimatedIcon icon={muted ? MicOff : Mic} size={20} />
          </button>

          <button
            type="button"
            onClick={() => void handleToggleCamera()}
            aria-label={camOn ? 'Desligar câmera' : 'Ligar câmera'}
            className={`flex h-12 w-12 items-center justify-center rounded-full border border-white/15 transition md:h-13 md:w-13 ${
              !camOn ? 'bg-white/10 text-white/65 hover:bg-white/20' : 'bg-white text-[#132133]'
            }`}
          >
            <AnimatedIcon icon={camOn ? Video : VideoOff} size={20} />
          </button>

          {camOn && !screenSharing && (
            <button
              type="button"
              onClick={() => void handleFlipCamera()}
              aria-label="Inverter câmera"
              title="Inverter câmera frontal/traseira"
              className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/15 text-white transition hover:bg-white/25 md:h-13 md:w-13"
            >
              <AnimatedIcon icon={RefreshCw} variant="spin" size={18} />
            </button>
          )}

          <button
            type="button"
            onClick={() => void toggleScreenShare()}
            aria-label={screenSharing ? 'Parar compartilhamento' : 'Compartilhar tela'}
            title={
              canScreenShare
                ? screenSharing
                  ? 'Parar compartilhamento'
                  : 'Compartilhar tela'
                : 'Compartilhar tela indisponível neste aparelho'
            }
            className={`flex h-12 w-12 items-center justify-center rounded-full border border-white/15 transition md:h-13 md:w-13 ${
              screenSharing
                ? 'bg-up text-[#132133]'
                : !canScreenShare
                  ? 'bg-white/5 text-white/40 opacity-60'
                  : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            <AnimatedIcon icon={screenSharing ? MonitorOff : Monitor} size={20} />
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !speaker;
              setSpeaker(next);
              unlockCallAudioInGesture();
              const remoteAud = remoteAudioStreamRef.current;
              if (remoteAud && remoteAud.getAudioTracks().length > 0) {
                void bindAndPlayRemoteCallAudio(remoteAud, next).then((ok) => {
                  setAudioBlocked(!ok);
                });
              }
            }}
            aria-label="Alternar viva-voz"
            className={`flex h-12 w-12 items-center justify-center rounded-full border border-white/15 transition md:h-13 md:w-13 ${
              speaker ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-white/5 text-white/50 hover:bg-white/15'
            }`}
          >
            <AnimatedIcon icon={speaker ? Volume2 : VolumeX} size={20} />
          </button>

          <button
            type="button"
            onClick={() => {
              clearRemoteCallAudio();
              onEnd();
            }}
            aria-label="Encerrar chamada"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-down text-white transition active:scale-95 md:h-13 md:w-13"
          >
            <AnimatedIcon icon={PhoneOff} size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}
