import { useEffect, useState, type VideoHTMLAttributes } from 'react';
import { readPostMediaFromVault } from '@/store';

interface VaultVideoProps extends Omit<VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  postId: string;
  src?: string;
  posterUrl?: string;
  videoRef?: React.Ref<HTMLVideoElement>;
  fallbackAlt?: string;
}

export function isUsableVideoUrl(url?: string): url is string {
  if (!url) return false;
  if (url === '__vault__') return false;
  if (url.startsWith('data:image/')) return false;
  return true;
}

export function VaultVideo({
  postId,
  src,
  posterUrl,
  videoRef,
  fallbackAlt = 'Vídeo',
  className,
  onClick,
  ...rest
}: VaultVideoProps) {
  const [vaultUrl, setVaultUrl] = useState<string | null>(null);
  const resolvedSrc = isUsableVideoUrl(src) ? src : isUsableVideoUrl(vaultUrl ?? undefined) ? vaultUrl : null;

  useEffect(() => {
    if (isUsableVideoUrl(src)) {
      setVaultUrl(null);
      return;
    }
    let cancelled = false;
    void readPostMediaFromVault(postId).then((stored) => {
      if (!cancelled && isUsableVideoUrl(stored ?? undefined)) {
        setVaultUrl(stored);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [postId, src]);

  if (!resolvedSrc) {
    if (posterUrl) {
      return (
        <img
          src={posterUrl}
          alt={fallbackAlt}
          referrerPolicy="no-referrer"
          onClick={onClick as unknown as React.MouseEventHandler<HTMLImageElement>}
          className={className}
        />
      );
    }
    return (
      <div
        onClick={onClick as unknown as React.MouseEventHandler<HTMLDivElement>}
        className={`flex items-center justify-center bg-black text-xs text-text-3 ${className || ''}`}
      >
        Carregando vídeo…
      </div>
    );
  }

  return (
    <video
      ref={videoRef}
      src={resolvedSrc}
      poster={posterUrl}
      onClick={onClick}
      className={className}
      {...rest}
    />
  );
}
