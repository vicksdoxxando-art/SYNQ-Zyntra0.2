import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignLeft,
  Bookmark,
  Brush,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Crop,
  Film,
  FlipHorizontal2,
  Gauge,
  Grid3X3,
  Heart,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  Layers,
  Music,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Timer,
  Trash2,
  Type,
  Users,
  Video,
  X,
  Zap,
  ZapOff,
  ZoomIn,
} from 'lucide-react';
import {
  prepareFile,
  type MusicTrack,
  type PreparedMedia,
  type TextOverlayItem,
} from '@/store';
import { MusicPickerSheet } from '@/components/MusicPickerSheet';
import { sanitizeRenderText, sanitizeSingleLineInput, sanitizeTextInput } from '@/utils/sanitize';

export interface MediaFilterPreset {
  id: string;
  label: string;
  css: string;
  badgeText?: string;
  swatchBg: string;
  swatchAccent: string;
  vignette?: boolean;
}

export const MEDIA_FILTERS: MediaFilterPreset[] = [
  {
    id: 'normal',
    label: 'Normal',
    css: 'none',
    swatchBg: 'linear-gradient(135deg, #27272a, #18181b)',
    swatchAccent: '#ffffff',
  },
  {
    id: 'clown',
    label: 'Pop Art',
    css: 'saturate(1.42) contrast(1.16) brightness(1.04)',
    swatchBg: 'linear-gradient(135deg, #f8fafc, #e2e8f0)',
    swatchAccent: '#ef4444',
  },
  {
    id: 'gotham',
    label: 'Gotham',
    css: 'grayscale(0.92) contrast(1.36) brightness(0.92)',
    badgeText: 'Gotham',
    swatchBg: 'linear-gradient(135deg, #18181b, #09090b)',
    swatchAccent: '#e4e4e7',
    vignette: true,
  },
  {
    id: 'uhd4k',
    label: '4K Ultra HD',
    css: 'contrast(1.18) saturate(1.18) brightness(1.03)',
    badgeText: '4K',
    swatchBg: 'linear-gradient(135deg, #1c1917, #0c0a09)',
    swatchAccent: '#facc15',
  },
  {
    id: 'paris',
    label: 'Paris',
    css: 'saturate(1.18) brightness(1.07) contrast(0.96)',
    swatchBg: 'linear-gradient(135deg, #fce7f3, #fbcfe8)',
    swatchAccent: '#be185d',
  },
  {
    id: 'oslo',
    label: 'Oslo P&B',
    css: 'grayscale(1) contrast(1.24)',
    swatchBg: 'linear-gradient(135deg, #52525b, #18181b)',
    swatchAccent: '#ffffff',
  },
  {
    id: 'tokyo',
    label: 'Tóquio Neon',
    css: 'saturate(1.48) contrast(1.16) hue-rotate(-10deg)',
    swatchBg: 'linear-gradient(135deg, #1e1b4b, #312e81)',
    swatchAccent: '#38bdf8',
  },
  {
    id: 'vintage',
    label: 'Retrô VHS',
    css: 'sepia(0.38) contrast(0.94) brightness(1.03)',
    swatchBg: 'linear-gradient(135deg, #78350f, #451a03)',
    swatchAccent: '#fcd34d',
    vignette: true,
  },
  {
    id: 'sunset',
    label: 'Pôr do Sol',
    css: 'sepia(0.24) saturate(1.36) brightness(1.05)',
    swatchBg: 'linear-gradient(135deg, #ea580c, #9a3412)',
    swatchAccent: '#fed7aa',
  },
  {
    id: 'dramatico',
    label: 'Dramático',
    css: 'contrast(1.26) saturate(0.84) brightness(0.95)',
    swatchBg: 'linear-gradient(135deg, #0f172a, #020617)',
    swatchAccent: '#2dd4bf',
    vignette: true,
  },
];

type StudioTab = 'post' | 'story' | 'reel' | 'live';
type AspectGuide = '9:16' | '3:4' | '1:1';
type FlashMode = 'off' | 'on' | 'auto';
type LiveAudience = 'Todos' | 'Seguidores' | 'Melhores Amigos';

interface DrawStroke {
  points: { x: number; y: number }[]; // normalized 0..1
  color: string;
  width: number;
}

const OVERLAY_COLORS = ['#FFFFFF', '#00D18F', '#F59E0B', '#EF4444', '#60A5FA', '#EC4899'];

const CREATE_GRADIENTS = [
  { id: 'emerald', label: 'Esmeralda', bg: 'linear-gradient(160deg, #052e16 0%, #065f46 52%, #00d18f 100%)', c1: '#052e16', c2: '#00d18f' },
  { id: 'obsidian', label: 'Obsidiana', bg: 'linear-gradient(160deg, #09090b 0%, #18181b 55%, #3f3f46 100%)', c1: '#09090b', c2: '#3f3f46' },
  { id: 'sunset', label: 'Crepúsculo', bg: 'linear-gradient(160deg, #7c2d12 0%, #db2777 55%, #f59e0b 100%)', c1: '#7c2d12', c2: '#f59e0b' },
  { id: 'ocean', label: 'Oceano', bg: 'linear-gradient(160deg, #0c4a6e 0%, #1d4ed8 55%, #38bdf8 100%)', c1: '#0c4a6e', c2: '#38bdf8' },
  { id: 'crimson', label: 'Carmesim', bg: 'linear-gradient(160deg, #450a0a 0%, #b91c1c 55%, #fb7185 100%)', c1: '#450a0a', c2: '#fb7185' },
  { id: 'gold', label: 'Dourado', bg: 'linear-gradient(160deg, #1c1917 0%, #78350f 55%, #facc15 100%)', c1: '#1c1917', c2: '#facc15' },
];

const SAVED_FILTERS_KEY = 'synq_saved_camera_filters';

function loadSavedFilterIds(): string[] {
  try {
    const raw = localStorage.getItem(SAVED_FILTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function pickSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

interface MediaCaptureEditorProps {
  initialMode?: 'foto' | 'boomerang' | 'reels';
  allowVideo?: boolean;
  onConfirm: (result: { media: PreparedMedia; music?: MusicTrack; mode: 'foto' | 'boomerang' | 'reels' }) => void;
  onCancel?: () => void;
  confirmLabel?: string;
}

export function MediaCaptureEditor({
  initialMode = 'foto',
  allowVideo = true,
  onConfirm,
  onCancel,
  confirmLabel = 'Avançar',
}: MediaCaptureEditorProps) {
  const defaultTab: StudioTab =
    initialMode === 'reels'
      ? 'reel'
      : initialMode === 'boomerang' || confirmLabel.toLowerCase().includes('story')
      ? 'story'
      : 'post';

  const [sourceTab, setSourceTab] = useState<'camera' | 'gallery'>('camera');
  const [studioTab, setStudioTab] = useState<StudioTab>(defaultTab);
  const [boomerangMode, setBoomerangMode] = useState<boolean>(initialMode === 'boomerang');
  const [handsFreeMode, setHandsFreeMode] = useState<boolean>(false);
  const [dualPipMode, setDualPipMode] = useState<boolean>(false);

  // Hardware & Camera settings
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(
    defaultTab === 'post' ? 'environment' : 'user'
  );
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceIndex, setDeviceIndex] = useState<number>(-1);
  const [flashMode, setFlashMode] = useState<FlashMode>('off');
  const [flashBurst, setFlashBurst] = useState(false);
  const [gridEnabled, setGridEnabled] = useState<boolean>(defaultTab === 'post');
  const [mirrorFront, setMirrorFront] = useState<boolean>(true);
  const [ultraHd, setUltraHd] = useState<boolean>(true);
  const [doubleTapFlip, setDoubleTapFlip] = useState<boolean>(true);
  const [timerSec, setTimerSec] = useState<0 | 3 | 10>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [zoomLevel, setZoomLevel] = useState<1 | 1.5 | 2>(1);
  const [aspectGuide, setAspectGuide] = useState<AspectGuide>('9:16');
  const [reelSpeed, setReelSpeed] = useState<0.5 | 1 | 2>(1);
  const [reelMaxSec, setReelMaxSec] = useState<15 | 30 | 60>(30);

  // UI Overlays inside camera
  const [filterId, setFilterId] = useState<string>('normal');
  const [savedFilterIds, setSavedFilterIds] = useState<string[]>(loadSavedFilterIds);
  const [showToolsExpanded, setShowToolsExpanded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createTextOpen, setCreateTextOpen] = useState(false);
  const [createTextBody, setCreateTextBody] = useState('');
  const [createGradIdx, setCreateGradIdx] = useState(0);

  // Live mode states
  const [liveTitleOpen, setLiveTitleOpen] = useState(false);
  const [liveTitle, setLiveTitle] = useState('');
  const [liveAudience, setLiveAudience] = useState<LiveAudience>('Todos');
  const [liveAudienceOpen, setLiveAudienceOpen] = useState(false);
  const [liveActive, setLiveActive] = useState(false);
  const [liveViewers, setLiveViewers] = useState(1);
  const [liveHearts, setLiveHearts] = useState<{ id: number; left: number }[]>([]);

  // Status & Recording
  const [camError, setCamError] = useState('');
  const [camNotice, setCamNotice] = useState('');
  const [recording, setRecording] = useState(false);
  const [boomerangProgress, setBoomerangProgress] = useState(0);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [busy, setBusy] = useState(false);

  // Post-capture Editor state
  const [draftMedia, setDraftMedia] = useState<PreparedMedia | null>(null);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [overlays, setOverlays] = useState<TextOverlayItem[]>([]);
  const [textDraft, setTextDraft] = useState('');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [addingText, setAddingText] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [activeStroke, setActiveStroke] = useState<DrawStroke | null>(null);
  const [brushColor, setBrushColor] = useState('#FFFFFF');
  const [brushWidth, setBrushWidth] = useState<4 | 8 | 14>(8);
  const [music, setMusic] = useState<MusicTrack | undefined>(undefined);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [editorTool, setEditorTool] = useState<'filters' | 'adjust' | 'text' | 'draw'>('filters');
  const [previewPaused, setPreviewPaused] = useState(false);

  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const draftVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const lastTapRef = useRef<number>(0);
  const countdownIntervalRef = useRef<number | null>(null);

  const activeFilter = useMemo(
    () => MEDIA_FILTERS.find((f) => f.id === filterId) ?? MEDIA_FILTERS[0],
    [filterId]
  );

  const effectiveCaptureMode: 'foto' | 'boomerang' | 'reels' =
    studioTab === 'reel' || studioTab === 'live' || handsFreeMode
      ? 'reels'
      : studioTab === 'story' && boomerangMode
      ? 'boomerang'
      : 'foto';

  const combinedFilterCss = useMemo(() => {
    const parts = [
      activeFilter.css !== 'none' ? activeFilter.css : '',
      brightness !== 100 ? `brightness(${brightness / 100})` : '',
      contrast !== 100 ? `contrast(${contrast / 100})` : '',
      saturation !== 100 ? `saturate(${saturation / 100})` : '',
    ].filter(Boolean);
    return parts.join(' ') || 'none';
  }, [activeFilter.css, brightness, contrast, saturation]);

  const stopCamera = () => {
    if (countdownIntervalRef.current) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null;
    }
  };

  // Apply real torch/zoom constraints on active video track when supported
  const applyHardwareTrackControls = async (stream: MediaStream) => {
    const track = stream.getVideoTracks()[0];
    if (!track || typeof track.getCapabilities !== 'function' || typeof track.applyConstraints !== 'function') {
      return;
    }
    try {
      const caps = track.getCapabilities() as MediaTrackCapabilities & {
        torch?: boolean;
        zoom?: { min: number; max: number };
      };
      const advanced: Record<string, unknown>[] = [];
      if (caps.torch && facingMode === 'environment') {
        advanced.push({ torch: flashMode === 'on' });
      }
      if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
        const clampedZoom = Math.min(caps.zoom.max, Math.max(caps.zoom.min, zoomLevel));
        advanced.push({ zoom: clampedZoom });
      }
      if (advanced.length > 0) {
        await track.applyConstraints({ advanced: advanced as MediaTrackConstraintSet[] });
      }
    } catch {
      // Silencioso em aparelhos que não expõem torch/zoom via WebRTC
    }
  };

  useEffect(() => {
    if (streamRef.current) {
      void applyHardwareTrackControls(streamRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flashMode, zoomLevel, facingMode]);

  useEffect(() => {
    if (sourceTab !== 'camera' || draftMedia || createTextOpen) {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCamError('');
    setCamNotice('');

    const initCamera = async () => {
      stopCamera();
      await new Promise((r) => setTimeout(r, 90));
      if (cancelled) return;

      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Câmera indisponível neste navegador. Use a Galeria.');
        return;
      }

      const wantAudio = studioTab === 'reel' || studioTab === 'live' || handsFreeMode;
      const chosenDevice =
        deviceIndex >= 0 && videoDevices[deviceIndex]?.deviceId
          ? videoDevices[deviceIndex].deviceId
          : undefined;
      const idealWidth = ultraHd ? 1920 : 1280;
      const idealHeight = ultraHd ? 1080 : 720;

      const attempts: MediaStreamConstraints[] = chosenDevice
        ? [
            { video: { deviceId: { exact: chosenDevice }, width: { ideal: idealWidth }, height: { ideal: idealHeight } }, audio: wantAudio },
            { video: { deviceId: { exact: chosenDevice } }, audio: false },
            { video: { facingMode: { ideal: facingMode } }, audio: false },
          ]
        : [
            {
              video: { facingMode: { ideal: facingMode }, width: { ideal: idealWidth }, height: { ideal: idealHeight } },
              audio: wantAudio,
            },
            { video: { facingMode: { ideal: facingMode } }, audio: false },
            { video: { facingMode }, audio: false },
            { video: true, audio: false },
          ];

      let acquired: MediaStream | null = null;
      for (let i = 0; i < attempts.length; i++) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia(attempts[i]);
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          acquired = stream;
          if (wantAudio && stream.getAudioTracks().length === 0) {
            setCamNotice('Gravando sem áudio (microfone indisponível).');
          }
          break;
        } catch {
          // próximo fallback mais permissivo
        }
      }

      if (!acquired) {
        if (!cancelled) {
          setCamError('Não foi possível acessar a câmera. Verifique as permissões ou escolha da Galeria.');
        }
        return;
      }

      streamRef.current = acquired;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = acquired;
        await videoPreviewRef.current.play().catch(() => {});
      }
      await applyHardwareTrackControls(acquired);

      try {
        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const cams = allDevices.filter((d) => d.kind === 'videoinput');
        if (!cancelled && cams.length > 0) {
          setVideoDevices(cams);
        }
      } catch {
        // ignore
      }
    };

    void initCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTab, facingMode, studioTab, handsFreeMode, draftMedia, deviceIndex, ultraHd, createTextOpen]);

  // Recording / Live timer
  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => {
      setRecordSeconds((s) => {
        const next = s + 1;
        if (studioTab === 'reel' && next >= reelMaxSec) {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
          }
          setRecording(false);
        }
        if (liveActive && next % 3 === 0) {
          setLiveViewers((v) => Math.max(1, v + (Math.random() > 0.35 ? 1 : 0)));
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [recording, studioTab, reelMaxSec, liveActive]);

  // Redraw brush strokes onto editor overlay canvas
  useEffect(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas || !draftMedia) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height))) {
      canvas.width = Math.round(rect.width);
      canvas.height = Math.round(rect.height);
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const all = activeStroke ? [...strokes, activeStroke] : strokes;
    for (const st of all) {
      if (st.points.length < 2) continue;
      ctx.beginPath();
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(st.points[0].x * canvas.width, st.points[0].y * canvas.height);
      for (let i = 1; i < st.points.length; i++) {
        ctx.lineTo(st.points[i].x * canvas.width, st.points[i].y * canvas.height);
      }
      ctx.stroke();
    }
  }, [strokes, activeStroke, draftMedia]);

  const handleFlipCamera = () => {
    if (recording || busy) return;
    if (videoDevices.length > 1) {
      const nextIdx = deviceIndex < 0 ? 1 : (deviceIndex + 1) % videoDevices.length;
      setDeviceIndex(nextIdx);
      const label = (videoDevices[nextIdx]?.label || '').toLowerCase();
      if (label.includes('front') || label.includes('user')) {
        setFacingMode('user');
      } else if (label.includes('back') || label.includes('rear') || label.includes('environment')) {
        setFacingMode('environment');
      } else {
        setFacingMode((m) => (m === 'user' ? 'environment' : 'user'));
      }
    } else {
      setDeviceIndex(-1);
      setFacingMode((m) => (m === 'user' ? 'environment' : 'user'));
    }
  };

  const handleStageTap = () => {
    if (!doubleTapFlip || recording || busy) return;
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      handleFlipCamera();
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const toggleSaveFilter = (id: string) => {
    setSavedFilterIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(SAVED_FILTERS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const capturePhotoNow = async () => {
    const vid = videoPreviewRef.current;
    if (!vid || !vid.videoWidth) return;

    // Front screen flash burst
    if (facingMode === 'user' && (flashMode === 'on' || flashMode === 'auto')) {
      setFlashBurst(true);
      await new Promise((r) => setTimeout(r, 220));
    }

    const srcW = vid.videoWidth;
    const srcH = vid.videoHeight;

    // Compute aspect crop in Post mode
    let cropW = srcW;
    let cropH = srcH;
    if (studioTab === 'post' && aspectGuide === '1:1') {
      const minSide = Math.min(srcW, srcH);
      cropW = minSide;
      cropH = minSide;
    } else if (studioTab === 'post' && aspectGuide === '3:4') {
      const targetRatio = 3 / 4;
      if (srcW / srcH > targetRatio) {
        cropH = srcH;
        cropW = Math.round(srcH * targetRatio);
      } else {
        cropW = srcW;
        cropH = Math.round(srcW / targetRatio);
      }
    }

    // Apply digital zoom crop
    const zoomedW = Math.round(cropW / zoomLevel);
    const zoomedH = Math.round(cropH / zoomLevel);
    const sx = Math.round((srcW - zoomedW) / 2);
    const sy = Math.round((srcH - zoomedH) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = cropW;
    canvas.height = cropH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setFlashBurst(false);
      return;
    }

    ctx.filter = activeFilter.css;
    ctx.save();
    if (facingMode === 'user' && mirrorFront) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(vid, sx, sy, zoomedW, zoomedH, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    if (activeFilter.vignette) {
      const grad = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        canvas.width * 0.25,
        canvas.width / 2,
        canvas.height / 2,
        canvas.width * 0.72
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    setFlashBurst(false);
    setDraftMedia({
      kind: 'image',
      dataUrl: canvas.toDataURL('image/jpeg', ultraHd ? 0.94 : 0.88),
      mimeType: 'image/jpeg',
      name: `camera_${Date.now()}.jpg`,
      exifStripped: true,
      filter: filterId,
    });
  };

  const captureBoomerangNow = async () => {
    const vid = videoPreviewRef.current;
    if (!vid || !vid.videoWidth || busy) return;
    setBusy(true);
    setBoomerangProgress(5);

    const width = Math.min(540, vid.videoWidth);
    const height = Math.round((vid.videoHeight / vid.videoWidth) * width);
    const offCanvas = document.createElement('canvas');
    offCanvas.width = width;
    offCanvas.height = height;
    const offCtx = offCanvas.getContext('2d');
    if (!offCtx) {
      setBusy(false);
      return;
    }

    const frames: ImageData[] = [];
    const totalFrames = 12;
    const stepMs = 115;

    for (let i = 0; i < totalFrames; i++) {
      offCtx.save();
      offCtx.filter = activeFilter.css;
      if (facingMode === 'user' && mirrorFront) {
        offCtx.translate(width, 0);
        offCtx.scale(-1, 1);
      }
      offCtx.drawImage(vid, 0, 0, width, height);
      offCtx.restore();
      frames.push(offCtx.getImageData(0, 0, width, height));
      setBoomerangProgress(Math.round(((i + 1) / totalFrames) * 70));
      await new Promise((r) => setTimeout(r, stepMs));
    }

    const sequence = [
      ...frames,
      ...frames.slice(1, -1).reverse(),
      ...frames,
      ...frames.slice(1, -1).reverse(),
    ];

    try {
      const stream = offCanvas.captureStream(16);
      const mimeType = pickSupportedRecorderMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 850_000 })
        : new MediaRecorder(stream, { videoBitsPerSecond: 850_000 });
      const actualMime = recorder.mimeType || mimeType || 'video/webm';
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const done = new Promise<string>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: actualMime });
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(blob);
        };
      });

      recorder.start();
      for (let i = 0; i < sequence.length; i++) {
        offCtx.putImageData(sequence[i], 0, 0);
        setBoomerangProgress(70 + Math.round(((i + 1) / sequence.length) * 30));
        await new Promise((r) => setTimeout(r, 55));
      }
      recorder.stop();
      const videoDataUrl = await done;
      setDraftMedia({
        kind: 'video',
        dataUrl: videoDataUrl,
        mimeType: actualMime,
        name: `boomerang_${Date.now()}.webm`,
        isBoomerang: true,
        filter: filterId,
      });
    } catch {
      offCtx.putImageData(frames[0], 0, 0);
      setDraftMedia({
        kind: 'image',
        dataUrl: offCanvas.toDataURL('image/jpeg', 0.9),
        mimeType: 'image/jpeg',
        name: `boomerang_frame_${Date.now()}.jpg`,
        exifStripped: true,
        isBoomerang: true,
        filter: filterId,
      });
    } finally {
      setBusy(false);
      setBoomerangProgress(0);
    }
  };

  const toggleVideoRecording = (isLiveStream = false) => {
    if (recording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setRecording(false);
      setLiveActive(false);
      return;
    }
    const stream = streamRef.current;
    if (!stream) {
      setCamError('Câmera não inicializada para gravação.');
      return;
    }

    try {
      recordedChunksRef.current = [];
      setRecordSeconds(0);
      if (isLiveStream) {
        setLiveActive(true);
        setLiveViewers(1);
      }
      const mimeType = pickSupportedRecorderMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 850_000 })
        : new MediaRecorder(stream, { videoBitsPerSecond: 850_000 });
      const actualMime = recorder.mimeType || mimeType || 'video/webm';
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: actualMime });
        if (blob.size === 0) return;
        const reader = new FileReader();
        reader.onload = () => {
          setDraftMedia({
            kind: 'video',
            dataUrl: String(reader.result),
            mimeType: actualMime,
            name: `${isLiveStream ? 'live' : 'reel'}_${Date.now()}.${actualMime.includes('mp4') ? 'mp4' : 'webm'}`,
            filter: filterId,
          });
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      setRecording(true);
    } catch {
      setCamNotice('Gravação direta não suportada neste aparelho. Tente escolher da Galeria.');
      setRecording(false);
      setLiveActive(false);
    }
  };

  const runCaptureAction = () => {
    if (studioTab === 'live') {
      toggleVideoRecording(true);
      return;
    }
    if (effectiveCaptureMode === 'reels') {
      if (recording) {
        toggleVideoRecording(false);
        return;
      }
      if (timerSec > 0) {
        startCountdown(() => toggleVideoRecording(false));
      } else {
        toggleVideoRecording(false);
      }
      return;
    }
    if (effectiveCaptureMode === 'boomerang') {
      if (timerSec > 0) {
        startCountdown(() => void captureBoomerangNow());
      } else {
        void captureBoomerangNow();
      }
      return;
    }
    // Foto
    if (timerSec > 0) {
      startCountdown(() => void capturePhotoNow());
    } else {
      void capturePhotoNow();
    }
  };

  const startCountdown = (onZero: () => void) => {
    if (countdown !== null) return;
    let remaining = timerSec;
    setCountdown(remaining);
    countdownIntervalRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownIntervalRef.current) {
          window.clearInterval(countdownIntervalRef.current);
          countdownIntervalRef.current = null;
        }
        setCountdown(null);
        onZero();
      } else {
        setCountdown(remaining);
      }
    }, 1000);
  };

  const spawnLiveHeart = () => {
    const id = Date.now() + Math.random();
    const left = 72 + Math.round(Math.random() * 18);
    setLiveHearts((prev) => [...prev.slice(-8), { id, left }]);
    window.setTimeout(() => {
      setLiveHearts((prev) => prev.filter((h) => h.id !== id));
    }, 1400);
  };

  const generateTextCard = () => {
    const text = sanitizeTextInput(createTextBody, 180);
    if (!text) return;
    const gradPreset = CREATE_GRADIENTS[createGradIdx] ?? CREATE_GRADIENTS[0];
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = studioTab === 'post' ? 1350 : 1920;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, gradPreset.c1);
    grad.addColorStop(1, gradPreset.c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle soft radial glow
    const glow = ctx.createRadialGradient(canvas.width * 0.5, canvas.height * 0.4, 40, canvas.width * 0.5, canvas.height * 0.4, 560);
    glow.addColorStop(0, 'rgba(255,255,255,0.16)');
    glow.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Word-wrap text
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 66px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 18;

    const maxWidth = canvas.width - 180;
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);

    const lineHeight = 86;
    const startY = canvas.height / 2 - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, canvas.width / 2, startY + idx * lineHeight);
    });

    setCreateTextOpen(false);
    setCreateTextBody('');
    setDraftMedia({
      kind: 'image',
      dataUrl: canvas.toDataURL('image/jpeg', 0.92),
      mimeType: 'image/jpeg',
      name: `texto_${Date.now()}.jpg`,
      exifStripped: true,
      filter: 'normal',
    });
  };

  const onGalleryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setCamNotice('');
    try {
      const prepared = await prepareFile(file);
      setDraftMedia(prepared);
      if (prepared.kind === 'video') setStudioTab('reel');
    } catch (err) {
      setCamNotice(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar este vídeo. Tente um arquivo MP4/WebM mais curto.'
      );
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const addTextOverlay = () => {
    const cleanText = sanitizeSingleLineInput(textDraft, 100);
    if (!cleanText) return;
    setOverlays((prev) => [
      ...prev,
      {
        id: `txt-${Date.now()}`,
        text: cleanText,
        color: textColor,
        x: 50,
        y: 45,
      },
    ]);
    setTextDraft('');
    setAddingText(false);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editorTool === 'draw' && activeStroke && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
      setActiveStroke((prev) => (prev ? { ...prev, points: [...prev.points, { x: nx, y: ny }] } : null));
      return;
    }
    if (!draggingId || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const x = Math.min(92, Math.max(8, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(92, Math.max(8, ((e.clientY - rect.top) / rect.height) * 100));
    setOverlays((prev) => prev.map((o) => (o.id === draggingId ? { ...o, x, y } : o)));
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editorTool !== 'draw' || draftMedia?.kind !== 'image' || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    setActiveStroke({ points: [{ x: nx, y: ny }], color: brushColor, width: brushWidth });
  };

  const handleStagePointerUp = () => {
    setDraggingId(null);
    if (activeStroke) {
      if (activeStroke.points.length >= 2) {
        setStrokes((prev) => [...prev, activeStroke]);
      }
      setActiveStroke(null);
    }
  };

  const bakeAndConfirm = async () => {
    if (!draftMedia) return;
    setBusy(true);
    try {
      if (draftMedia.kind === 'image') {
        const bakedUrl = await new Promise<string>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(draftMedia.dataUrl);
              return;
            }
            ctx.filter = combinedFilterCss;
            ctx.drawImage(img, 0, 0);
            ctx.filter = 'none';

            // Bake freehand brush strokes
            for (const st of strokes) {
              if (st.points.length < 2) continue;
              ctx.beginPath();
              ctx.strokeStyle = st.color;
              ctx.lineWidth = st.width * Math.max(1, canvas.width / 380);
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.moveTo(st.points[0].x * canvas.width, st.points[0].y * canvas.height);
              for (let i = 1; i < st.points.length; i++) {
                ctx.lineTo(st.points[i].x * canvas.width, st.points[i].y * canvas.height);
              }
              ctx.stroke();
            }

            // Bake text overlays
            for (const ov of overlays) {
              const px = (ov.x / 100) * canvas.width;
              const py = (ov.y / 100) * canvas.height;
              const fontSize = Math.max(24, Math.round(canvas.width * 0.056));
              ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.shadowColor = 'rgba(0,0,0,0.85)';
              ctx.shadowBlur = 10;
              ctx.fillStyle = ov.color;
              ctx.fillText(ov.text, px, py);
            }

            resolve(canvas.toDataURL('image/jpeg', 0.92));
          };
          img.onerror = () => resolve(draftMedia.dataUrl);
          img.src = draftMedia.dataUrl;
        });

        onConfirm({
          media: {
            ...draftMedia,
            dataUrl: bakedUrl,
            exifStripped: true,
            filter: filterId,
            textOverlays: overlays,
          },
          music,
          mode: effectiveCaptureMode,
        });
      } else {
        onConfirm({
          media: {
            ...draftMedia,
            filter: combinedFilterCss,
            textOverlays: overlays,
          },
          music,
          mode: effectiveCaptureMode,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const renderPortal = (node: React.ReactNode) => {
    if (typeof document !== 'undefined') {
      return createPortal(node, document.body);
    }
    return node;
  };

  // ============================================================================
  // 1. EDITOR EM TELA INTEIRA APÓS CAPTURA OU SELEÇÃO
  // ============================================================================
  if (draftMedia) {
    return renderPortal(
      <div className="fixed inset-0 z-[70] flex h-dvh w-full flex-col bg-black text-white select-none">
        <div className="mx-auto flex h-full w-full max-w-[480px] flex-col">
          {/* Barra Superior do Editor */}
          <div className="flex items-center justify-between px-4 pb-2 pt-3">
            <button
              type="button"
              onClick={() => {
                setDraftMedia(null);
                setOverlays([]);
                setStrokes([]);
                setBrightness(100);
                setContrast(100);
                setSaturation(100);
                setFilterId('normal');
              }}
              aria-label="Descartar e gravar novamente"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-2 text-xs font-medium text-white/90">
              <span>
                {draftMedia.isBoomerang ? 'Boomerang' : draftMedia.kind === 'video' ? 'Take' : 'Foto'}
              </span>
              {draftMedia.exifStripped && (
                <>
                  <span aria-hidden="true" className="text-white/40">·</span>
                  <span className="inline-flex items-center gap-1 text-up">
                    <ShieldCheck size={12} /> Sem EXIF
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMusicPickerOpen(true)}
              className="flex h-11 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-semibold text-up hover:bg-white/20"
            >
              <Music size={15} strokeWidth={1.5} />
              {music ? 'Trocar' : 'Música'}
            </button>
          </div>

          {/* Palco Central */}
          <div
            ref={stageRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerLeave={handleStagePointerUp}
            className={`relative mx-2 flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[26px] bg-black ${
              editorTool === 'draw' && draftMedia.kind === 'image' ? 'cursor-crosshair touch-none' : ''
            }`}
          >
            {draftMedia.kind === 'video' ? (
              <div className="relative flex h-full w-full items-center justify-center">
                <video
                  ref={draftVideoRef}
                  src={draftMedia.dataUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  style={{ filter: combinedFilterCss }}
                  className="h-full w-full bg-black object-contain"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = draftVideoRef.current;
                    if (!v) return;
                    if (v.paused) {
                      void v.play();
                      setPreviewPaused(false);
                    } else {
                      v.pause();
                      setPreviewPaused(true);
                    }
                  }}
                  aria-label={previewPaused ? 'Reproduzir prévia' : 'Pausar prévia'}
                  className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md"
                >
                  {previewPaused ? <Play size={16} fill="currentColor" /> : <Pause size={16} />}
                </button>
              </div>
            ) : (
              <img
                src={draftMedia.dataUrl}
                alt="Prévia da mídia"
                style={{ filter: combinedFilterCss }}
                className="pointer-events-none h-full w-full bg-black object-contain"
              />
            )}

            {/* Canvas de Desenho Livre */}
            {draftMedia.kind === 'image' && (
              <canvas
                ref={drawCanvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
            )}

            {overlays.map((ov) => (
              <div
                key={ov.id}
                onPointerDown={(e) => {
                  if (editorTool === 'draw') return;
                  e.stopPropagation();
                  setDraggingId(ov.id);
                }}
                style={{ left: `${ov.x}%`, top: `${ov.y}%`, color: ov.color }}
                className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-lg px-2 py-1 text-lg font-bold drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] active:cursor-grabbing"
              >
                {sanitizeRenderText(ov.text)}
              </div>
            ))}

            {music && (
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 rounded-full bg-black/75 px-3.5 py-2 backdrop-blur-md hairline">
                <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-white">
                  <Music size={14} strokeWidth={1.5} className="shrink-0 text-up" />
                  <span className="truncate">
                    {music.title} — {music.artist} ({music.durationSec}s)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMusic(undefined)}
                  aria-label="Remover música"
                  className="text-white/65 hover:text-down"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>

          {/* Ferramentas do Editor */}
          <div className="space-y-2.5 bg-black px-4 pb-6 pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1 rounded-xl border border-white/12 bg-[#16161B] p-1">
                <button
                  type="button"
                  onClick={() => setEditorTool('filters')}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    editorTool === 'filters' ? 'bg-white text-[#132133]' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal size={12} strokeWidth={1.5} /> Filtros
                </button>
                <button
                  type="button"
                  onClick={() => setEditorTool('adjust')}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    editorTool === 'adjust' ? 'bg-white text-[#132133]' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal size={12} strokeWidth={1.5} /> Luz & Cor
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditorTool('text');
                    setAddingText(true);
                  }}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    editorTool === 'text' ? 'bg-white text-[#132133]' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Type size={12} strokeWidth={1.5} /> Texto
                </button>
                {draftMedia.kind === 'image' && (
                  <button
                    type="button"
                    onClick={() => setEditorTool('draw')}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                      editorTool === 'draw' ? 'bg-white text-[#132133]' : 'text-white/70 hover:text-white'
                    }`}
                  >
                    <Brush size={12} strokeWidth={1.5} /> Pincel
                  </button>
                )}
              </div>
            </div>

            {editorTool === 'filters' && (
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                {MEDIA_FILTERS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setFilterId(preset.id)}
                    className={`shrink-0 rounded-xl border border-white/12 px-3 py-1.5 text-xs font-medium transition ${
                      filterId === preset.id
                        ? 'bg-white text-[#132133]'
                        : 'bg-[#16161B] text-white/70 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            {editorTool === 'adjust' && (
              <div className="space-y-2 rounded-xl border border-white/12 bg-[#16161B] p-3">
                <div className="flex items-center justify-between text-xs text-white/70">
                  <span>Brilho</span>
                  <span className="font-mono tabular-nums text-white">{brightness}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={145}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-white"
                />
                <div className="flex items-center justify-between text-xs text-white/70">
                  <span>Contraste</span>
                  <span className="font-mono tabular-nums text-white">{contrast}%</span>
                </div>
                <input
                  type="range"
                  min={65}
                  max={150}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full accent-white"
                />
                <div className="flex items-center justify-between text-xs text-white/70">
                  <span>Saturação</span>
                  <span className="font-mono tabular-nums text-white">{saturation}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={180}
                  value={saturation}
                  onChange={(e) => setSaturation(Number(e.target.value))}
                  className="w-full accent-white"
                />
              </div>
            )}

            {editorTool === 'text' && (
              <div className="space-y-2 rounded-xl border border-white/12 bg-[#16161B] p-3">
                {addingText ? (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        value={textDraft}
                        onChange={(e) => setTextDraft(e.target.value)}
                        placeholder="Digite o texto (arraste na imagem)…"
                        maxLength={45}
                        className="flex-1 rounded-lg border border-white/10 bg-white/10 px-3 py-2 text-xs text-white placeholder:text-white/45 outline-none"
                      />
                      <button
                        type="button"
                        onClick={addTextOverlay}
                        className="rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[#132133]"
                      >
                        Adicionar
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      {OVERLAY_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setTextColor(c)}
                          style={{ backgroundColor: c }}
                          aria-label={`Cor ${c}`}
                          className={`h-7 w-7 rounded-full border-2 ${
                            textColor === c ? 'scale-110 border-up' : 'border-transparent'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingText(true)}
                    className="w-full rounded-lg bg-white/10 py-2 text-xs font-medium text-white hover:bg-white/15"
                  >
                    + Adicionar Texto (Aa)
                  </button>
                )}

                {overlays.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {overlays.map((ov) => (
                      <span
                        key={ov.id}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white"
                      >
                        {ov.text}
                        <button
                          type="button"
                          onClick={() => setOverlays((p) => p.filter((x) => x.id !== ov.id))}
                          aria-label="Excluir texto"
                          className="text-white/55 hover:text-down"
                        >
                          <Trash2 size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {editorTool === 'draw' && draftMedia.kind === 'image' && (
              <div className="space-y-2.5 rounded-xl border border-white/12 bg-[#16161B] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {OVERLAY_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setBrushColor(c)}
                        style={{ backgroundColor: c }}
                        aria-label={`Cor do pincel ${c}`}
                        className={`h-7 w-7 rounded-full border-2 ${
                          brushColor === c ? 'scale-110 border-up' : 'border-transparent'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setStrokes((p) => p.slice(0, -1))}
                      disabled={strokes.length === 0}
                      className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white disabled:opacity-40"
                    >
                      Desfazer
                    </button>
                    <button
                      type="button"
                      onClick={() => setStrokes([])}
                      disabled={strokes.length === 0}
                      className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-down disabled:opacity-40"
                    >
                      Limpar
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-white/70">
                  <span>Espessura:</span>
                  {([4, 8, 14] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setBrushWidth(w)}
                      className={`rounded-md px-2.5 py-1 font-medium ${
                        brushWidth === w ? 'bg-white text-[#132133]' : 'bg-white/10 text-white'
                      }`}
                    >
                      {w === 4 ? 'Fino' : w === 8 ? 'Médio' : 'Grosso'}
                    </button>
                  ))}
                  <span className="ml-auto text-white/55">Desenhe na foto</span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={bakeAndConfirm}
              disabled={busy}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-sm font-semibold text-[#132133] disabled:opacity-40"
            >
              <Check size={16} />
              {busy ? 'Processando…' : confirmLabel}
            </button>
          </div>
        </div>

        <MusicPickerSheet
          open={musicPickerOpen}
          onClose={() => setMusicPickerOpen(false)}
          onSelect={(track) => setMusic(track)}
          title="Pesquisar músicas"
        />
      </div>
    );
  }

  // ============================================================================
  // 2. MODO CRIAR TEXTO (Aa) EM TELA INTEIRA
  // ============================================================================
  if (createTextOpen) {
    const grad = CREATE_GRADIENTS[createGradIdx] ?? CREATE_GRADIENTS[0];
    return renderPortal(
      <div className="fixed inset-0 z-[70] flex h-dvh w-full flex-col bg-black text-white select-none">
        <div className="mx-auto flex h-full w-full max-w-[480px] flex-col">
          <div
            className="relative flex flex-1 flex-col justify-between overflow-hidden rounded-[26px] p-5"
            style={{ background: grad.bg }}
          >
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setCreateTextOpen(false)}
                aria-label="Voltar à câmera"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md"
              >
                <X size={20} />
              </button>
              <span className="text-xs font-semibold text-white/90">Modo Criar (Aa)</span>
              <button
                type="button"
                onClick={() => setMusicPickerOpen(true)}
                aria-label="Adicionar música"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md"
              >
                <Music size={18} strokeWidth={1.5} />
              </button>
            </div>

            <textarea
              value={createTextBody}
              onChange={(e) => setCreateTextBody(e.target.value)}
              placeholder="Digite algo para compartilhar…"
              maxLength={180}
              rows={4}
              autoFocus
              className="w-full resize-none bg-transparent text-center text-2xl font-bold leading-snug text-white placeholder:text-white/55 focus:outline-none"
            />

            <div className="flex items-center justify-center gap-2.5">
              {CREATE_GRADIENTS.map((g, idx) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setCreateGradIdx(idx)}
                  style={{ background: g.bg }}
                  aria-label={`Fundo ${g.label}`}
                  className={`h-8 w-8 rounded-full border-2 transition ${
                    createGradIdx === idx ? 'scale-110 border-white' : 'border-white/30'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-4 py-4">
            <button
              type="button"
              onClick={() => setCreateTextOpen(false)}
              className="min-h-[44px] rounded-full bg-white/15 px-5 text-xs font-semibold text-white hover:bg-white/25"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={generateTextCard}
              disabled={!createTextBody.trim()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-[#132133] disabled:opacity-40"
            >
              <Check size={16} />
              Continuar com Texto
            </button>
          </div>
        </div>

        <MusicPickerSheet
          open={musicPickerOpen}
          onClose={() => setMusicPickerOpen(false)}
          onSelect={(track) => setMusic(track)}
          title="Pesquisar músicas"
        />
      </div>
    );
  }

  // ============================================================================
  // 3. CÂMERA EM TELA INTEIRA (ESTILO INSTAGRAM / 3 PRINTS)
  // ============================================================================
  if (sourceTab === 'camera') {
    const isFilterSelected = filterId !== 'normal';
    const isSavedFilter = savedFilterIds.includes(filterId);

    // Carousel of effects with active shutter style
    const modeTabs: { id: StudioTab; label: string }[] = [
      { id: 'post', label: 'POST' },
      { id: 'story', label: 'MOMENTO' },
      ...(allowVideo
        ? ([
            { id: 'reel', label: 'TAKE' },
            { id: 'live', label: 'LIVE' },
          ] as { id: StudioTab; label: string }[])
        : []),
    ];

    const hasCustomSettings = gridEnabled || ultraHd || timerSec > 0 || !mirrorFront;

    return renderPortal(
      <div className="fixed inset-0 z-[70] flex h-dvh w-full flex-col bg-black text-white select-none">
        <div className="mx-auto flex h-full w-full max-w-[480px] flex-col">
          {/* Visor Principal Arredondado */}
          <div
            onClick={handleStageTap}
            className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[26px] bg-black"
          >
            {camError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <Camera size={36} strokeWidth={1.4} className="text-white/60" />
                <p className="text-sm text-white/80">{camError}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="min-h-[44px] rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#132133]"
                  >
                    Abrir Galeria
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCamError('');
                      setDeviceIndex(-1);
                    }}
                    className="min-h-[44px] rounded-full bg-white/15 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/25"
                  >
                    Tentar de novo
                  </button>
                </div>
              </div>
            ) : (
              <video
                ref={videoPreviewRef}
                autoPlay
                playsInline
                muted
                style={{
                  filter: activeFilter.css,
                  transform: `${facingMode === 'user' && mirrorFront ? 'scaleX(-1) ' : ''}scale(${zoomLevel})`,
                }}
                className="h-full w-full bg-black object-contain transition-transform duration-200"
              />
            )}

            {/* Vinheta sutil para filtros cinematográficos / VHS */}
            {activeFilter.vignette && !camError && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle, rgba(0,0,0,0) 52%, rgba(0,0,0,0.48) 100%)',
                }}
              />
            )}

            {/* Flash branco frontal na captura */}
            {flashBurst && (
              <div className="pointer-events-none absolute inset-0 z-50 bg-white/95 transition-opacity" />
            )}

            {/* Grade 3x3 (Regra dos Terços - Print 3) */}
            {gridEnabled && !camError && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10">
                <div className="absolute bottom-0 top-0 left-1/3 w-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,0.6)]" />
                <div className="absolute bottom-0 top-0 left-2/3 w-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,0.6)]" />
                <div className="absolute left-0 right-0 top-1/3 h-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,0.6)]" />
                <div className="absolute left-0 right-0 top-2/3 h-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,0.6)]" />
              </div>
            )}

            {/* Guia de Enquadramento de Proporção no modo POST */}
            {studioTab === 'post' && aspectGuide !== '9:16' && !camError && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <div
                  className={`w-full border-y border-white/60 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] ${
                    aspectGuide === '1:1' ? 'aspect-square' : 'aspect-[3/4]'
                  }`}
                />
              </div>
            )}

            {/* Mini preview Dual PiP quando ativado no Story */}
            {dualPipMode && !camError && (
              <div className="absolute right-4 top-20 z-20 flex h-28 w-20 flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-white/80 bg-black/70 shadow-lg">
                <FlipHorizontal2 size={18} className="text-white/85" />
                <span className="mt-1 text-[10px] font-semibold text-white/90">Dual Cam</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleFlipCamera();
                  }}
                  className="mt-1 rounded bg-white/20 px-1.5 py-0.5 text-[9px] font-medium text-white"
                >
                  Alternar
                </button>
              </div>
            )}

            {/* Barra Superior Flutuante (X · Flash · Configurações) */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/65 via-black/25 to-transparent px-4 pb-8 pt-4"
            >
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  if (onCancel) onCancel();
                  else setSourceTab('gallery');
                }}
                aria-label="Fechar câmera"
                className="flex h-11 w-11 items-center justify-center rounded-full text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] hover:bg-black/35"
              >
                <X size={26} strokeWidth={1.4} />
              </button>

              {recording ? (
                <div className="flex items-center gap-2 rounded-full bg-down px-3.5 py-1.5 text-xs font-semibold text-white shadow">
                  <span>{liveActive ? 'AO VIVO' : 'GRAVANDO'}</span>
                  <span className="font-mono tabular-nums">
                    {String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:
                    {String(recordSeconds % 60).padStart(2, '0')}
                  </span>
                  {liveActive && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users size={12} /> {liveViewers}
                      </span>
                    </>
                  )}
                </div>
              ) : studioTab !== 'live' ? (
                <button
                  type="button"
                  onClick={() =>
                    setFlashMode((m) => (m === 'off' ? 'on' : m === 'on' ? 'auto' : 'off'))
                  }
                  aria-label="Alternar flash"
                  className="flex h-11 items-center gap-1 rounded-full px-3 text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] hover:bg-black/35"
                >
                  {flashMode === 'off' ? (
                    <ZapOff size={23} />
                  ) : (
                    <>
                      <Zap size={23} className="text-amber-300" fill="currentColor" />
                      {flashMode === 'auto' && (
                        <span className="text-[11px] font-bold text-amber-300">A</span>
                      )}
                    </>
                  )}
                </button>
              ) : (
                <div className="w-11" />
              )}

              <button
                type="button"
                onClick={() => setSettingsOpen((o) => !o)}
                aria-label="Configurações da câmera"
                className="relative flex h-11 w-11 items-center justify-center rounded-full text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] hover:bg-black/35"
              >
                <Settings size={24} />
                {hasCustomSettings && (
                  <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-black/60" />
                )}
              </button>
            </div>

            {/* Avisos discretos (Temporizador, Música selecionada, Sem áudio) */}
            <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex flex-col items-center gap-1.5 px-4">
              {camNotice && !camError && (
                <div className="rounded-full bg-black/70 px-3 py-1 text-[11px] text-amber-300 backdrop-blur-md">
                  {camNotice}
                </div>
              )}
              {music && (
                <div className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                  <Music size={12} strokeWidth={1.5} className="text-up" />
                  <span className="max-w-[200px] truncate">{music.title}</span>
                  <button
                    type="button"
                    onClick={() => setMusic(undefined)}
                    aria-label="Remover música"
                    className="ml-1 text-white/60 hover:text-white"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
              {liveTitle && studioTab === 'live' && (
                <div className="rounded-full bg-black/70 px-3.5 py-1 text-xs font-semibold text-white backdrop-blur-md">
                  {liveTitle}
                </div>
              )}
            </div>

            {/* Contagem Regressiva Grande no Centro */}
            {countdown !== null && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/25">
                <span className="font-mono text-8xl font-bold text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)] tabular-nums">
                  {countdown}
                </span>
              </div>
            )}

            {/* Corações Flutuantes no Modo Ao Vivo */}
            {liveHearts.map((h) => (
              <div
                key={h.id}
                style={{ left: `${h.left}%` }}
                className="pointer-events-none absolute bottom-32 z-30 animate-bounce text-rose-500 drop-shadow"
              >
                <Heart size={24} fill="currentColor" />
              </div>
            ))}

            {/* Barra Lateral Esquerda Flutuante Contextual (Prints 1 & 2) */}
            {!camError && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute left-3.5 top-1/2 z-20 flex -translate-y-1/2 flex-col items-start gap-3"
              >
                {studioTab === 'story' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setCreateTextOpen(true)}
                      aria-label="Modo Criar Texto"
                      className="flex h-11 min-w-[44px] items-center gap-2 rounded-full px-1.5 text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] hover:bg-black/30"
                    >
                      <span className="text-[20px] font-bold tracking-tight">Aa</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setBoomerangMode((b) => !b);
                        setHandsFreeMode(false);
                      }}
                      aria-label="Modo Boomerang"
                      className={`flex h-11 min-w-[44px] items-center justify-center rounded-full px-1.5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] ${
                        boomerangMode ? 'bg-white text-black' : 'text-white hover:bg-black/30'
                      }`}
                    >
                      <InfinityIcon size={23} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setFilterId((prev) => (prev === 'normal' ? 'paris' : 'normal'))}
                      aria-label="Efeitos e Pincel"
                      className={`flex h-11 min-w-[44px] items-center justify-center rounded-full px-1.5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] ${
                        isFilterSelected ? 'bg-white text-black' : 'text-white hover:bg-black/30'
                      }`}
                    >
                      <Brush size={20} strokeWidth={1.5} />
                    </button>

                    {showToolsExpanded && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setHandsFreeMode((h) => !h);
                            setBoomerangMode(false);
                          }}
                          aria-label="Mãos livres"
                          className={`flex h-11 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                            handsFreeMode ? 'bg-white text-black' : 'bg-black/40 text-white'
                          }`}
                        >
                          <Video size={17} />
                          <span>Mãos Livres</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDualPipMode((d) => !d)}
                          aria-label="Câmera Dupla"
                          className={`flex h-11 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                            dualPipMode ? 'bg-white text-black' : 'bg-black/40 text-white'
                          }`}
                        >
                          <Layers size={17} />
                          <span>Dual</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setGridEnabled((g) => !g)}
                          aria-label="Grade 3x3"
                          className={`flex h-11 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                            gridEnabled ? 'bg-white text-black' : 'bg-black/40 text-white'
                          }`}
                        >
                          <Grid3X3 size={17} />
                          <span>Grade</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setTimerSec((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))}
                          aria-label="Temporizador"
                          className={`flex h-11 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                            timerSec > 0 ? 'bg-white text-black' : 'bg-black/40 text-white'
                          }`}
                        >
                          <Timer size={17} />
                          <span>{timerSec > 0 ? `${timerSec}s` : 'Timer'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setMusicPickerOpen(true)}
                          aria-label="Música"
                          className={`flex h-11 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                            music ? 'bg-up text-black' : 'bg-black/40 text-white'
                          }`}
                        >
                          <Music size={17} strokeWidth={1.5} />
                          <span>Música</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowToolsExpanded((e) => !e)}
                      aria-label={showToolsExpanded ? 'Recolher ferramentas' : 'Mais ferramentas'}
                      className="flex h-10 min-w-[44px] items-center justify-center rounded-full text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] hover:bg-black/30"
                    >
                      {showToolsExpanded ? <ChevronUp size={22} /> : <ChevronDown size={22} />}
                    </button>
                  </>
                )}

                {studioTab === 'post' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setGridEnabled((g) => !g)}
                      aria-label="Grade 3x3"
                      className={`flex h-11 items-center gap-2 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                        gridEnabled ? 'bg-white text-black' : 'bg-black/45 text-white'
                      }`}
                    >
                      <Grid3X3 size={18} />
                      {showToolsExpanded && <span>Grade 3x3</span>}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setAspectGuide((a) => (a === '9:16' ? '3:4' : a === '3:4' ? '1:1' : '9:16'))
                      }
                      aria-label="Proporção"
                      className="flex h-11 items-center gap-1.5 rounded-full bg-black/45 px-2.5 text-xs font-semibold text-white drop-shadow"
                    >
                      <Crop size={17} />
                      <span className="tabular-nums">{aspectGuide}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setZoomLevel((z) => (z === 1 ? 1.5 : z === 1.5 ? 2 : 1))}
                      aria-label="Zoom"
                      className="flex h-11 items-center gap-1.5 rounded-full bg-black/45 px-2.5 text-xs font-semibold text-white drop-shadow"
                    >
                      <ZoomIn size={17} />
                      <span className="tabular-nums">{zoomLevel}x</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTimerSec((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))}
                      aria-label="Temporizador"
                      className={`flex h-11 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                        timerSec > 0 ? 'bg-white text-black' : 'bg-black/45 text-white'
                      }`}
                    >
                      <Timer size={17} />
                      {timerSec > 0 && <span className="tabular-nums">{timerSec}s</span>}
                    </button>

                    <button
                      type="button"
                      onClick={() => setCreateTextOpen(true)}
                      aria-label="Criar Texto"
                      className="flex h-11 items-center justify-center rounded-full bg-black/45 px-2.5 text-white drop-shadow"
                    >
                      <span className="text-base font-bold">Aa</span>
                    </button>
                  </>
                )}

                {studioTab === 'reel' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setMusicPickerOpen(true)}
                      aria-label="Música para Take"
                      className={`flex h-11 items-center gap-2 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                        music ? 'bg-up text-black' : 'bg-black/45 text-white'
                      }`}
                    >
                      <Music size={18} strokeWidth={1.5} />
                      <span>Áudio</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setReelSpeed((s) => (s === 1 ? 2 : s === 2 ? 0.5 : 1))}
                      aria-label="Velocidade do Take"
                      className="flex h-11 items-center gap-1.5 rounded-full bg-black/45 px-2.5 text-xs font-semibold text-white drop-shadow"
                    >
                      <Gauge size={17} />
                      <span className="tabular-nums">{reelSpeed}x</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setReelMaxSec((d) => (d === 15 ? 30 : d === 30 ? 60 : 15))}
                      aria-label="Duração máxima"
                      className="flex h-11 items-center gap-1.5 rounded-full bg-black/45 px-2.5 text-xs font-semibold text-white drop-shadow"
                    >
                      <Clock size={17} />
                      <span className="tabular-nums">{reelMaxSec}s</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTimerSec((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))}
                      aria-label="Temporizador"
                      className={`flex h-11 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold drop-shadow ${
                        timerSec > 0 ? 'bg-white text-black' : 'bg-black/45 text-white'
                      }`}
                    >
                      <Timer size={17} />
                      {timerSec > 0 && <span className="tabular-nums">{timerSec}s</span>}
                    </button>

                    <button
                      type="button"
                      onClick={() => setGridEnabled((g) => !g)}
                      aria-label="Grade 3x3"
                      className={`flex h-11 items-center justify-center rounded-full px-2.5 drop-shadow ${
                        gridEnabled ? 'bg-white text-black' : 'bg-black/45 text-white'
                      }`}
                    >
                      <Grid3X3 size={18} />
                    </button>
                  </>
                )}

                {studioTab === 'live' && (
                  <button
                    type="button"
                    onClick={() => setLiveTitleOpen((o) => !o)}
                    aria-label="Definir título da live"
                    className="flex h-11 items-center gap-2 rounded-full bg-black/40 px-3 text-sm font-semibold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] backdrop-blur-sm"
                  >
                    <AlignLeft size={20} />
                    <span>Título</span>
                  </button>
                )}
              </div>
            )}

            {/* Editor Inline de Título da Live */}
            {studioTab === 'live' && liveTitleOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-6 top-20 z-30 flex items-center gap-2 rounded-2xl bg-black/80 p-2.5 backdrop-blur-md hairline"
              >
                <input
                  value={liveTitle}
                  onChange={(e) => setLiveTitle(e.target.value)}
                  placeholder="Escreva um título para a live…"
                  maxLength={60}
                  autoFocus
                  className="flex-1 bg-transparent px-2 text-sm text-white outline-none placeholder:text-white/50"
                />
                <button
                  type="button"
                  onClick={() => setLiveTitleOpen(false)}
                  className="rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-black"
                >
                  OK
                </button>
              </div>
            )}

            {/* Seletor de Público do Ao Vivo (Print 2) */}
            {studioTab === 'live' && !liveActive && !camError && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-0 bottom-28 z-20 flex flex-col items-center gap-2 px-4"
              >
                <div className="rounded-xl bg-zinc-800/90 px-4 py-2 text-center text-xs font-medium text-white shadow-lg backdrop-blur-md">
                  Escolha quem pode ver seu vídeo ao vivo
                </div>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setLiveAudienceOpen((o) => !o)}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900/90 px-3.5 py-1.5 text-xs font-semibold text-white shadow backdrop-blur-md"
                  >
                    <Users size={14} />
                    <span>{liveAudience}</span>
                    <ChevronDown size={14} />
                  </button>
                  {liveAudienceOpen && (
                    <div className="absolute left-1/2 top-full z-30 mt-1.5 w-44 -translate-x-1/2 overflow-hidden rounded-xl bg-zinc-900/95 p-1 shadow-xl backdrop-blur-md hairline">
                      {(['Todos', 'Seguidores', 'Melhores Amigos'] as LiveAudience[]).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            setLiveAudience(opt);
                            setLiveAudienceOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium ${
                            liveAudience === opt ? 'bg-white text-black' : 'text-white hover:bg-white/10'
                          }`}
                        >
                          <span>{opt}</span>
                          {liveAudience === opt && <Check size={13} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Botão de Reações durante a Live */}
            {studioTab === 'live' && liveActive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  spawnLiveHeart();
                }}
                aria-label="Enviar coração na live"
                className="absolute bottom-28 right-4 z-30 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-rose-500 backdrop-blur-md"
              >
                <Heart size={20} fill="currentColor" />
              </button>
            )}

            {/* Progresso de Captura Boomerang */}
            {boomerangProgress > 0 && (
              <div className="absolute inset-x-6 bottom-28 z-30 space-y-1.5 rounded-2xl bg-black/80 p-3 backdrop-blur-md">
                <div className="text-center text-xs font-semibold text-white">
                  Capturando Boomerang… {boomerangProgress}%
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-up transition-[width] duration-100"
                    style={{ width: `${boomerangProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Área Inferior dentro do Visor: Botão de Captura + Carrossel de Filtros (Prints 1, 2 e 3) */}
            {!camError && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/75 via-black/30 to-transparent pb-4 pt-10"
              >
                {studioTab === 'post' ? (
                  <div className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={runCaptureAction}
                      aria-label="Tirar foto"
                      className="flex h-[74px] w-[74px] items-center justify-center rounded-full border-[4px] border-white bg-black/15 p-1 transition active:scale-95 disabled:opacity-50"
                    >
                      <span className="h-full w-full rounded-full bg-white" />
                    </button>
                  </div>
                ) : (
                  <div className="no-scrollbar flex items-center gap-3.5 overflow-x-auto pl-[calc(50%-37px)] pr-6">
                    {/* Disparador Principal */}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={runCaptureAction}
                      aria-label={
                        studioTab === 'live'
                          ? liveActive
                            ? 'Encerrar transmissão'
                            : 'Iniciar transmissão ao vivo'
                          : recording
                          ? 'Parar gravação'
                          : 'Capturar mídia'
                      }
                      className={`relative flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-full border-[4px] transition active:scale-95 disabled:opacity-50 ${
                        recording
                          ? 'border-red-500 bg-red-600/25'
                          : 'border-white bg-white/10'
                      }`}
                    >
                      {recording ? (
                        <Square size={24} className="text-red-500" fill="currentColor" />
                      ) : studioTab === 'live' ? (
                        <span className="flex h-[60px] w-[60px] items-center justify-center rounded-full bg-white text-black">
                          <Radio size={28} strokeWidth={1.4} />
                        </span>
                      ) : studioTab === 'story' && boomerangMode ? (
                        <span className="flex h-[60px] w-[60px] items-center justify-center rounded-full bg-white text-black">
                          <InfinityIcon size={26} />
                        </span>
                      ) : studioTab === 'reel' ? (
                        <span className="flex h-[60px] w-[60px] items-center justify-center rounded-full bg-gradient-to-tr from-rose-500 via-fuchsia-500 to-amber-400 p-1">
                          <span className="h-full w-full rounded-full border-2 border-black/40 bg-white/95" />
                        </span>
                      ) : (
                        <span className="h-[60px] w-[60px] rounded-full bg-white" />
                      )}
                    </button>

                    {/* Bolinhas de Filtros / Efeitos (Prints 1 & 2) */}
                    {MEDIA_FILTERS.map((preset) => {
                      const active = filterId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setFilterId(preset.id)}
                          aria-label={`Filtro ${preset.label}`}
                          className={`relative flex h-[50px] w-[50px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-full border-2 transition ${
                            active
                              ? 'scale-110 border-white shadow-[0_0_0_2px_rgba(0,0,0,0.65)]'
                              : 'border-white/45 opacity-85 hover:opacity-100'
                          }`}
                          style={{ background: preset.swatchBg }}
                        >
                          {preset.badgeText ? (
                            <span
                              className="text-[10px] font-bold leading-tight"
                              style={{ color: preset.swatchAccent }}
                            >
                              {preset.badgeText}
                            </span>
                          ) : preset.id === 'normal' ? (
                            <SlidersHorizontal size={16} strokeWidth={1.5} className="text-white/80" />
                          ) : (
                            <span
                              className="h-4 w-4 rounded-full"
                              style={{ backgroundColor: preset.swatchAccent }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Painel de Configurações da Câmera (Gear Overlay) */}
            {settingsOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-4 top-16 z-40 space-y-3 rounded-2xl bg-zinc-950/95 p-4 shadow-2xl backdrop-blur-xl hairline"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Configurações da Câmera</span>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    aria-label="Fechar configurações"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center justify-between py-1">
                    <span className="text-white/90">Grade 3x3 (Regra dos Terços)</span>
                    <input
                      type="checkbox"
                      checked={gridEnabled}
                      onChange={(e) => setGridEnabled(e.target.checked)}
                      className="h-4 w-4 accent-up"
                    />
                  </label>
                  <label className="flex items-center justify-between py-1">
                    <span className="text-white/90">Espelhar câmera frontal</span>
                    <input
                      type="checkbox"
                      checked={mirrorFront}
                      onChange={(e) => setMirrorFront(e.target.checked)}
                      className="h-4 w-4 accent-up"
                    />
                  </label>
                  <label className="flex items-center justify-between py-1">
                    <span className="text-white/90">Alta definição (Full HD / 4K)</span>
                    <input
                      type="checkbox"
                      checked={ultraHd}
                      onChange={(e) => setUltraHd(e.target.checked)}
                      className="h-4 w-4 accent-up"
                    />
                  </label>
                  <label className="flex items-center justify-between py-1">
                    <span className="text-white/90">Toque duplo na tela para virar</span>
                    <input
                      type="checkbox"
                      checked={doubleTapFlip}
                      onChange={(e) => setDoubleTapFlip(e.target.checked)}
                      className="h-4 w-4 accent-up"
                    />
                  </label>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-white/90">Temporizador</span>
                    <div className="flex gap-1">
                      {([0, 3, 10] as const).map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setTimerSec(sec)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                            timerSec === sec ? 'bg-white text-black' : 'bg-white/10 text-white'
                          }`}
                        >
                          {sec === 0 ? 'Off' : `${sec}s`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Faixa Inferior Preta: Galeria · POST / STORY / REEL / LIVE (ou Pílula de Filtro) · Virar Câmera */}
          <div className="flex items-center justify-between gap-2 bg-black px-4 pb-5 pt-3.5">
            {/* Botão Galeria (Canto inferior esquerdo) */}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Abrir Galeria"
              className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-white/75 bg-zinc-900 text-white hover:border-white"
            >
              <ImageIcon size={18} />
            </button>

            {/* Centro: Pílula do Filtro Ativo (Print 1) OU Seletor POST · STORY · REEL · LIVE (Prints 2 & 3) */}
            {isFilterSelected && studioTab !== 'live' ? (
              <div className="flex min-w-0 flex-1 items-center justify-between rounded-full bg-zinc-900 px-3 py-1.5 hairline">
                <button
                  type="button"
                  onClick={() => toggleSaveFilter(filterId)}
                  aria-label={isSavedFilter ? 'Remover filtro salvo' : 'Salvar filtro'}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                    isSavedFilter ? 'text-up' : 'text-white/80 hover:text-white'
                  }`}
                >
                  <Bookmark size={16} fill={isSavedFilter ? 'currentColor' : 'none'} />
                </button>
                <span className="truncate px-2 text-xs font-semibold text-white">
                  {activeFilter.label}
                </span>
                <button
                  type="button"
                  onClick={() => setFilterId('normal')}
                  aria-label="Limpar filtro"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/70 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>
            ) : (
              <div className="no-scrollbar flex flex-1 items-center justify-center gap-4 overflow-x-auto px-1">
                {modeTabs.map((tab) => {
                  const active = studioTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      disabled={recording || busy}
                      onClick={() => {
                        setStudioTab(tab.id);
                        setShowToolsExpanded(false);
                        setLiveTitleOpen(false);
                        setLiveAudienceOpen(false);
                        if (tab.id === 'post') setGridEnabled(true);
                      }}
                      className={`whitespace-nowrap shrink-0 py-1.5 text-[13px] font-bold tracking-wider transition ${
                        active ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Botão Trocar Câmera (Canto inferior direito) */}
            <button
              type="button"
              onClick={handleFlipCamera}
              disabled={recording || busy}
              aria-label="Virar câmera"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/10 disabled:opacity-40"
            >
              <RefreshCw size={22} />
            </button>
          </div>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={onGalleryFile}
        />

        <MusicPickerSheet
          open={musicPickerOpen}
          onClose={() => setMusicPickerOpen(false)}
          onSelect={(track) => setMusic(track)}
          title="Pesquisar músicas"
        />
      </div>
    );
  }

  // ============================================================================
  // 4. ABA GALERIA (FALLBACK DENTRO DO SHEET)
  // ============================================================================
  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 hairline">
        <button
          type="button"
          onClick={() => setSourceTab('camera')}
          className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold text-text-2 transition hover:text-text"
        >
          <Camera size={14} strokeWidth={1.5} />
          Câmera (Tela Inteira)
        </button>
        <button
          type="button"
          onClick={() => setSourceTab('gallery')}
          className="flex items-center justify-center gap-1.5 rounded-lg bg-cta py-2 text-xs font-semibold text-cta-text shadow-sm transition"
        >
          <ImageIcon size={14} strokeWidth={1.5} />
          Galeria
        </button>
      </div>

      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-hairline bg-surface-2 py-14 text-text-2 transition hover:bg-surface-3 disabled:opacity-50"
      >
        <div className="flex gap-3 text-text-2">
          <ImageIcon size={22} strokeWidth={1.5} />
          <Film size={22} strokeWidth={1.5} />
        </div>
        <span className="text-sm font-medium text-text">
          {busy ? 'Limpando EXIF e carregando…' : 'Escolher foto, GIF ou vídeo da Galeria'}
        </span>
        <span className="flex items-center gap-1 text-[11px] text-text-3">
          <ShieldCheck size={12} strokeWidth={1.5} className="text-up" />
          Metadados EXIF e GPS removidos automaticamente
        </span>
      </button>

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={onGalleryFile}
      />
    </div>
  );
}
