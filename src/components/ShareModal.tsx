import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Instagram,
  Loader2,
  MessageCircle,
  Send,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { Sheet } from '@/components/Sheet';
import {
  readPostMediaFromVault,
  type Post,
  type PreparedMedia,
  type StoryItem,
} from '@/store';
import { sanitizeRenderText } from '@/utils/sanitize';

export interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  post?: Post | null;
  story?: StoryItem | null;
  shareTitle?: string;
  shareText?: string;
  shareUrl?: string;
}

function drawWatermarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  handleLabel: string
) {
  const minDim = Math.min(width, height);
  const scale = Math.max(0.75, Math.min(2.2, minDim / 720));
  const fontSize = Math.round(18 * scale);
  const padX = Math.round(14 * scale);
  const padY = Math.round(8 * scale);
  const margin = Math.round(18 * scale);

  const label = `SYNQ · ${handleLabel}`;
  ctx.save();
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", Inter, sans-serif`;
  const textWidth = ctx.measureText(label).width;
  const dotRadius = Math.round(5 * scale);
  const gap = Math.round(8 * scale);
  const pillW = textWidth + padX * 2 + dotRadius * 2 + gap;
  const pillH = fontSize + padY * 2;
  const x = Math.max(margin, width - pillW - margin);
  const y = Math.max(margin, height - pillH - margin);
  const radius = pillH / 2;

  // Translucent obsidian glass badge
  ctx.fillStyle = 'rgba(11, 11, 15, 0.72)';
  ctx.beginPath();
  ctx.roundRect(x, y, pillW, pillH, radius);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = Math.max(1, scale);
  ctx.stroke();

  // Emerald pulse indicator dot
  const dotCx = x + padX + dotRadius;
  const dotCy = y + pillH / 2;
  ctx.fillStyle = '#00D18F';
  ctx.beginPath();
  ctx.arc(dotCx, dotCy, dotRadius, 0, Math.PI * 2);
  ctx.fill();

  // Watermark label
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, dotCx + dotRadius + gap, y + pillH / 2 + 1);

  // Subtle top-left SYNQ tag
  const topFont = Math.round(13 * scale);
  ctx.font = `800 ${topFont}px "Plus Jakarta Sans", Inter, sans-serif`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 6;
  ctx.fillText('SYNQ', margin, margin + topFont / 2);
  ctx.restore();
}

function pickWatermarkedMime(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const m of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) {
      return m;
    }
  }
  return '';
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function ShareModal({
  open,
  onClose,
  post,
  story,
  shareTitle,
  shareText,
  shareUrl,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [igFeedback, setIgFeedback] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadStatus, setDownloadStatus] = useState('');
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!open) {
      cancelledRef.current = true;
      setDownloading(false);
      setDownloadProgress(0);
      setDownloadStatus('');
      setCopied(false);
      setIgFeedback('');
    } else {
      cancelledRef.current = false;
    }
  }, [open]);

  const rawMedia: PreparedMedia | undefined = post?.media || story?.media;
  const mediaId = post?.id || story?.id || '';
  const rawAuthorHandle = post?.authorHandle || story?.authorHandle || '@synq.official';
  const cleanHandle = sanitizeRenderText(
    rawAuthorHandle.startsWith('@') ? rawAuthorHandle : `@${rawAuthorHandle}`
  );
  const cleanAuthorName = sanitizeRenderText(
    post?.authorName || story?.authorName || 'SYNQ'
  );
  const cleanCaption = sanitizeRenderText(
    shareText || post?.caption || story?.caption || ''
  );

  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://synq.social';
  const resolvedShareUrl =
    shareUrl ||
    (post?.id
      ? `${origin}/?post=${encodeURIComponent(post.id)}`
      : story?.id
        ? `${origin}/?momento=${encodeURIComponent(story.id)}`
        : origin);

  const summaryTitle = sanitizeRenderText(
    shareTitle || `${cleanAuthorName} no SYNQ`
  );
  const fullShareText = cleanCaption
    ? `${cleanCaption.slice(0, 140)} — por ${cleanHandle} no SYNQ`
    : `Confira esse conteúdo de ${cleanHandle} no SYNQ`;

  const copyToClipboard = async (textToCopy: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      return true;
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = textToCopy;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        return true;
      } catch {
        return false;
      }
    }
  };

  const handleCopyLink = async () => {
    const ok = await copyToClipboard(resolvedShareUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const openExternalShare = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: summaryTitle,
        text: fullShareText,
        url: resolvedShareUrl,
      });
    } catch {
      // User dismissed native share dialog
    }
  };

  const handleInstagramShare = async () => {
    await copyToClipboard(`${fullShareText}\n${resolvedShareUrl}`);
    setIgFeedback('Legenda e link copiados! Cole no seu Momento/Direct do Instagram.');
    setTimeout(() => setIgFeedback(''), 3500);
    openExternalShare('https://www.instagram.com/');
  };

  const resolveMediaDataUrl = async (): Promise<string | null> => {
    if (!rawMedia) return null;
    if (rawMedia.dataUrl && rawMedia.dataUrl !== '__vault__') {
      return rawMedia.dataUrl;
    }
    if (mediaId) {
      const fromVault = await readPostMediaFromVault(mediaId);
      if (fromVault) return fromVault;
    }
    return rawMedia.posterUrl || null;
  };

  const renderWatermarkedImageDownload = async (imgUrl: string, baseSlug: string) => {
    const img = new Image();
    if (!imgUrl.startsWith('data:') && !imgUrl.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Não foi possível carregar a imagem.'));
      img.src = imgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 1080;
    canvas.height = img.naturalHeight || 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponível');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    drawWatermarkOnCanvas(ctx, canvas.width, canvas.height, cleanHandle);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png', 0.95)
    );
    if (!blob) throw new Error('Falha ao gerar imagem.');
    triggerBlobDownload(blob, `${baseSlug}-synq.png`);
  };

  const handleDownloadWatermarked = async () => {
    if (!rawMedia || downloading) return;
    setDownloading(true);
    setDownloadProgress(5);
    setDownloadStatus('Preparando mídia com marca d’água SYNQ…');

    const safeSlug = (cleanHandle.replace(/[^a-zA-Z0-9_-]/g, '') || 'take').toLowerCase();

    try {
      const src = await resolveMediaDataUrl();
      if (!src) {
        throw new Error('Arquivo de mídia indisponível neste dispositivo.');
      }

      if (rawMedia.kind !== 'video') {
        await renderWatermarkedImageDownload(src, safeSlug);
        setDownloadProgress(100);
        setDownloadStatus('Foto salva com marca d’água SYNQ!');
        setTimeout(() => setDownloadStatus(''), 3000);
        return;
      }

      // Render video frame-by-frame with SYNQ watermark stamped on canvas
      const video = document.createElement('video');
      if (!src.startsWith('data:') && !src.startsWith('blob:')) {
        video.crossOrigin = 'anonymous';
      }
      video.playsInline = true;
      video.muted = true;
      video.preload = 'auto';
      video.src = src;

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Tempo limite ao carregar vídeo.')), 10000);
        video.onloadedmetadata = () => {
          clearTimeout(timer);
          resolve();
        };
        video.onerror = () => {
          clearTimeout(timer);
          reject(new Error('Não foi possível decodificar o vídeo.'));
        };
      });

      const vw = video.videoWidth || 720;
      const vh = video.videoHeight || 1280;
      const maxEdge = 1080;
      const ratio = Math.min(1, maxEdge / Math.max(vw, vh));
      const outW = Math.max(320, Math.round((vw * ratio) / 2) * 2);
      const outH = Math.max(240, Math.round((vh * ratio) / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
        // Fallback: export watermarked frame or original file
        if (rawMedia.posterUrl) {
          await renderWatermarkedImageDownload(rawMedia.posterUrl, safeSlug);
          setDownloadStatus('Capa salva com marca d’água SYNQ (navegador sem gravação de vídeo).');
          return;
        }
        throw new Error('Exportação de vídeo indisponível neste navegador.');
      }

      const canvasStream = canvas.captureStream(30);
      const mimeType = pickWatermarkedMime();
      const recorder = mimeType
        ? new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: 2_200_000 })
        : new MediaRecorder(canvasStream);

      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          const outMime = recorder.mimeType || mimeType || 'video/webm';
          resolve(new Blob(chunks, { type: outMime }));
        };
        recorder.onerror = () => reject(new Error('Falha ao gravar vídeo com marca d’água.'));
      });

      const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration, 45) : 12;
      video.currentTime = 0;
      recorder.start(250);
      await video.play();

      let stopped = false;
      await new Promise<void>((resolve) => {
        const tick = () => {
          if (cancelledRef.current || stopped || video.ended || video.currentTime >= durationSec) {
            stopped = true;
            resolve();
            return;
          }
          try {
            ctx.drawImage(video, 0, 0, outW, outH);
            drawWatermarkOnCanvas(ctx, outW, outH, cleanHandle);
          } catch {
            // CORS-tainted frame fallback
            stopped = true;
            resolve();
            return;
          }
          const pct = Math.min(96, Math.max(8, Math.round((video.currentTime / durationSec) * 95)));
          setDownloadProgress(pct);
          setDownloadStatus(`Aplicando marca d’água SYNQ… ${pct}%`);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      video.pause();
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      if (cancelledRef.current) return;

      const recordedBlob = await donePromise;
      const ext = recordedBlob.type.includes('mp4') ? 'mp4' : 'webm';
      if (recordedBlob.size > 0) {
        triggerBlobDownload(recordedBlob, `${safeSlug}-synq.${ext}`);
        setDownloadProgress(100);
        setDownloadStatus('Vídeo baixado com marca d’água SYNQ!');
        setTimeout(() => setDownloadStatus(''), 3200);
      } else if (rawMedia.posterUrl) {
        await renderWatermarkedImageDownload(rawMedia.posterUrl, safeSlug);
        setDownloadStatus('Capa salva com marca d’água SYNQ.');
      } else {
        throw new Error('Não foi possível exportar este vídeo.');
      }
    } catch (err) {
      setDownloadStatus(
        err instanceof Error
          ? err.message
          : 'Não foi possível aplicar a marca d’água neste arquivo.'
      );
    } finally {
      setDownloading(false);
    }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${fullShareText}\n${resolvedShareUrl}`)}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(resolvedShareUrl)}&quote=${encodeURIComponent(fullShareText)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(resolvedShareUrl)}&text=${encodeURIComponent(fullShareText)}`;
  const xTwitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(fullShareText)}&url=${encodeURIComponent(resolvedShareUrl)}`;
  const supportsNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <Sheet open={open} onClose={onClose} title="Compartilhar" zIndexClass="z-[90]">
      <div className="space-y-4 p-4">
        {/* Card resumo do conteúdo */}
        <div className="flex items-center gap-3 rounded-2xl bg-surface-2/80 p-3 hairline">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-up">
            <Share2 size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-white">{summaryTitle}</div>
            <p className="truncate text-[11px] text-text-3">
              {cleanCaption || resolvedShareUrl}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-text-2">
            {rawMedia?.kind === 'video' ? 'Vídeo / Take' : rawMedia ? 'Foto' : 'Link'}
          </span>
        </div>

        {/* Baixar com marca d'água SYNQ (Apple Glass style) */}
        {rawMedia && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleDownloadWatermarked}
              disabled={downloading}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/15 bg-white/[0.08] px-4 py-3 text-left text-white shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-xl transition hover:bg-white/[0.13] disabled:opacity-65"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-up/20 text-up">
                  {downloading ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    {rawMedia.kind === 'video'
                      ? 'Baixar vídeo com marca d’água'
                      : 'Baixar foto com marca d’água'}
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-text-3">
                    <ShieldCheck size={11} strokeWidth={1.5} className="text-up" />
                    <span>Inclui selo SYNQ · {cleanHandle}</span>
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-black">
                {downloading ? `${downloadProgress}%` : 'Baixar'}
              </span>
            </button>

            {downloading && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full bg-up transition-all duration-200"
                  style={{ width: `${downloadProgress}%` }}
                />
              </div>
            )}

            {downloadStatus && (
              <p className="px-1 text-[11px] font-medium text-up">{downloadStatus}</p>
            )}
          </div>
        )}

        {/* Copiar link */}
        <div className="flex items-center gap-2 rounded-2xl bg-surface-2 p-2 hairline">
          <span className="min-w-0 flex-1 truncate px-2 font-mono text-[11px] text-text-2">
            {resolvedShareUrl}
          </span>
          <button
            type="button"
            onClick={handleCopyLink}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-black transition hover:bg-white/90"
          >
            {copied ? <Check size={14} className="text-emerald-700" /> : <Copy size={14} />}
            <span>{copied ? 'Copiado!' : 'Copiar link'}</span>
          </button>
        </div>

        {/* Redes vizinhas */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-text-3">
            Compartilhar em redes vizinhas
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            <button
              type="button"
              onClick={() => openExternalShare(whatsappUrl)}
              className="flex flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.05] px-2 py-3 text-white backdrop-blur-md transition hover:bg-emerald-500/20"
            >
              <MessageCircle size={18} className="text-emerald-400" />
              <span className="text-[11px] font-medium">WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={handleInstagramShare}
              className="flex flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.05] px-2 py-3 text-white backdrop-blur-md transition hover:bg-pink-500/20"
            >
              <Instagram size={18} className="text-pink-400" />
              <span className="text-[11px] font-medium">Instagram</span>
            </button>

            <button
              type="button"
              onClick={() => openExternalShare(facebookUrl)}
              className="flex flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.05] px-2 py-3 text-white backdrop-blur-md transition hover:bg-blue-500/20"
            >
              <ExternalLink size={18} className="text-blue-400" />
              <span className="text-[11px] font-medium">Facebook</span>
            </button>

            <button
              type="button"
              onClick={() => openExternalShare(telegramUrl)}
              className="flex flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.05] px-2 py-3 text-white backdrop-blur-md transition hover:bg-sky-500/20"
            >
              <Send size={18} className="text-sky-400" />
              <span className="text-[11px] font-medium">Telegram</span>
            </button>

            <button
              type="button"
              onClick={() => openExternalShare(xTwitterUrl)}
              className="flex flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.05] px-2 py-3 text-white backdrop-blur-md transition hover:bg-white/15"
            >
              <Share2 size={18} className="text-white" />
              <span className="text-[11px] font-medium">X / Twitter</span>
            </button>
          </div>

          {igFeedback && (
            <p className="text-[11px] font-medium text-pink-300">{igFeedback}</p>
          )}

          {supportsNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-surface-2 py-2.5 text-xs font-semibold text-white transition hover:bg-surface-3 hairline"
            >
              <Share2 size={14} />
              <span>Mais opções do dispositivo</span>
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
