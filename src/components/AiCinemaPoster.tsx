import { useState } from 'react';
import { Clapperboard, Film, Play, Tv } from 'lucide-react';
import type { CinemaCandidate } from '@/components/CinemaView';

interface AiCinemaPosterProps {
  item: CinemaCandidate;
  onClick?: () => void;
  compact?: boolean;
}

function MotifArtwork({
  motif,
  accent,
}: {
  motif: CinemaCandidate['posterSpec']['motif'];
  accent: string;
}) {
  if (motif === 'cosmic') {
    return (
      <svg viewBox="0 0 300 450" className="pointer-events-none absolute inset-0 h-full w-full opacity-55" aria-hidden="true">
        <circle cx="150" cy="175" r="108" fill="none" stroke={accent} strokeWidth="1.2" strokeOpacity="0.45" />
        <ellipse cx="150" cy="175" rx="145" ry="42" transform="rotate(-18 150 175)" fill="none" stroke="#FFFFFF" strokeWidth="1" strokeOpacity="0.28" />
        <circle cx="150" cy="175" r="46" fill={accent} fillOpacity="0.16" />
        <circle cx="72" cy="88" r="2.5" fill="#FFFFFF" fillOpacity="0.65" />
        <circle cx="238" cy="105" r="2" fill={accent} fillOpacity="0.85" />
        <circle cx="52" cy="285" r="1.8" fill="#FFFFFF" fillOpacity="0.5" />
      </svg>
    );
  }
  if (motif === 'mecha') {
    return (
      <svg viewBox="0 0 300 450" className="pointer-events-none absolute inset-0 h-full w-full opacity-55" aria-hidden="true">
        <polygon points="150,55 245,195 150,285 55,195" fill="none" stroke={accent} strokeWidth="1.5" strokeOpacity="0.45" />
        <polygon points="150,95 215,195 150,248 85,195" fill={accent} fillOpacity="0.12" />
        <line x1="28" y1="60" x2="272" y2="60" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="1" />
        <line x1="28" y1="305" x2="272" y2="305" stroke={accent} strokeOpacity="0.35" strokeWidth="1" />
      </svg>
    );
  }
  if (motif === 'noir') {
    return (
      <svg viewBox="0 0 300 450" className="pointer-events-none absolute inset-0 h-full w-full opacity-50" aria-hidden="true">
        <polygon points="90,0 240,0 185,450 25,450" fill="#FFFFFF" fillOpacity="0.06" />
        <rect x="44" y="56" width="212" height="236" rx="2" fill="none" stroke={accent} strokeOpacity="0.32" strokeWidth="1.2" />
        <line x1="44" y1="145" x2="256" y2="145" stroke="#FFFFFF" strokeOpacity="0.12" strokeWidth="1" />
      </svg>
    );
  }
  if (motif === 'crimson') {
    return (
      <svg viewBox="0 0 300 450" className="pointer-events-none absolute inset-0 h-full w-full opacity-60" aria-hidden="true">
        <circle cx="150" cy="170" r="84" fill={accent} fillOpacity="0.22" />
        <path d="M40 270 L150 115 L260 270 Z" fill="none" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="1.3" />
      </svg>
    );
  }
  if (motif === 'fantasy') {
    return (
      <svg viewBox="0 0 300 450" className="pointer-events-none absolute inset-0 h-full w-full opacity-55" aria-hidden="true">
        <path d="M150 58 C210 115 215 210 150 280 C85 210 90 115 150 58 Z" fill={accent} fillOpacity="0.16" stroke={accent} strokeOpacity="0.45" strokeWidth="1.2" />
        <circle cx="150" cy="168" r="118" fill="none" stroke="#FFFFFF" strokeOpacity="0.14" strokeDasharray="4 6" />
      </svg>
    );
  }
  // cyber
  return (
    <svg viewBox="0 0 300 450" className="pointer-events-none absolute inset-0 h-full w-full opacity-55" aria-hidden="true">
      <rect x="36" y="48" width="228" height="228" fill="none" stroke={accent} strokeOpacity="0.35" strokeWidth="1.2" />
      <path d="M36 220 L110 165 L175 195 L264 115" fill="none" stroke={accent} strokeOpacity="0.7" strokeWidth="1.6" />
      <circle cx="175" cy="195" r="24" fill={accent} fillOpacity="0.16" />
    </svg>
  );
}

export function AiCinemaPoster({ item, onClick, compact = false }: AiCinemaPosterProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const { posterSpec } = item;
  const showCover = Boolean(item.coverImageUrl && !imgFailed);

  const CategoryIcon =
    item.category === 'Anime' ? Clapperboard : item.category === 'Série' ? Tv : Film;

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
      style={{
        backgroundImage: `radial-gradient(circle at 75% 22%, ${posterSpec.accentColor}38, transparent 58%), linear-gradient(155deg, ${posterSpec.primaryColor} 0%, ${posterSpec.secondaryColor} 100%)`,
      }}
      className={`group relative aspect-[2/3] w-full overflow-hidden rounded-2xl bg-[#0D0E12] hairline select-none ${
        onClick ? 'cursor-pointer' : ''
      }`}
    >
      {showCover && (
        <img
          src={item.coverImageUrl}
          alt={`Pôster de ${item.title}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 h-full w-full object-cover opacity-85 transition duration-300 group-hover:scale-[1.03]"
        />
      )}

      {!showCover && (
        <MotifArtwork motif={posterSpec.motif} accent={posterSpec.accentColor} />
      )}

      {/* Measured contrast scrim for crisp WCAG AA readability */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-black/25" />

      {/* Top editorial header */}
      <div className={`relative z-10 flex items-center justify-between gap-1.5 text-[11px] font-medium text-white/90 ${compact ? 'p-2' : 'p-3'}`}>
        <span className="inline-flex items-center gap-1 truncate">
          <CategoryIcon size={11} style={{ color: posterSpec.accentColor }} />
          {!compact && (
            <>
              <span>{item.category}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span className="tabular-nums">{item.releaseYear}</span>
        </span>
        {item.isLiveChannel || item.category === 'Ao Vivo' ? (
          <span className="rounded bg-down px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-white shadow">
            AO VIVO
          </span>
        ) : item.dubbedPtBr ? (
          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-bold text-up backdrop-blur-sm">
            PT-BR
          </span>
        ) : (
          <span className="font-mono text-[10px] font-bold tabular-nums text-white/90">
            {item.aiScore}
          </span>
        )}
      </div>

      {/* Play trailer center affordance */}
      {onClick && (
        <div
          className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center transition ${
            compact ? 'opacity-0 group-hover:opacity-100' : 'opacity-85 group-hover:opacity-100'
          }`}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-md hairline transition group-hover:scale-105">
            <Play size={16} fill="currentColor" className="ml-0.5" />
          </div>
        </div>
      )}

      {/* Theatrical bottom lockup */}
      <div className={`absolute inset-x-0 bottom-0 z-10 text-left ${compact ? 'space-y-0.5 p-2.5' : 'space-y-1 p-3.5'}`}>
        {!compact && (
          <div
            className="text-[10px] font-semibold tracking-wide"
            style={{ color: posterSpec.accentColor }}
          >
            {posterSpec.badgeLabelPtBr} · {item.genre}
          </div>
        )}
        <h3
          className={`font-bold leading-tight tracking-tight text-white [text-wrap:balance] ${
            compact ? 'line-clamp-2 text-xs sm:text-[13px]' : 'line-clamp-2 text-base'
          }`}
        >
          {item.title}
        </h3>
        {!compact && (
          <p className="line-clamp-2 text-[11px] leading-snug text-white/75">
            {posterSpec.taglinePtBr}
          </p>
        )}
      </div>
    </div>
  );
}
