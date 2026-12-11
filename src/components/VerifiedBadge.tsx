import { useId, useState } from 'react';
import { X } from 'lucide-react';
import type { VerificationTier } from '@/store';

export interface BadgeTierMeta {
  tier: Exclude<VerificationTier, 'none'>;
  shortLabel: string;
  title: string;
  description: string;
  accentClass: string;
}

export const BADGE_TIER_META: Record<Exclude<VerificationTier, 'none'>, BadgeTierMeta> = {
  blue: {
    tier: 'blue',
    shortLabel: 'Blue - Padrão',
    title: 'Verificado / Assinante',
    description:
      'Selo azul atribuído a usuários autenticados, membros verificados e assinantes VIP da plataforma SYNQ.',
    accentClass: 'text-[#0284C7] dark:text-[#38BDF8]',
  },
  monochrome: {
    tier: 'monochrome',
    shortLabel: 'Black & White - Influenciador',
    title: 'Influenciador / Criador',
    description:
      'Selo monocromático de alto contraste reservado para criadores de conteúdo, artistas e influenciadores reconhecidos.',
    accentClass: 'text-text',
  },
  gold: {
    tier: 'gold',
    shortLabel: 'Gold - Amigo/Parceiro',
    title: 'Parceiro / Amigo do Dono',
    description:
      'Selo dourado metálico exclusivo concedido manualmente pelo Fundador a parceiros estratégicos e amigos próximos.',
    accentClass: 'text-[#D97706] dark:text-[#FBBF24]',
  },
  platinum: {
    tier: 'platinum',
    shortLabel: 'Platinum - Fundador / Oficial',
    title: 'Fundador / Oficial SYNQ',
    description:
      'Selo Platinum iridescente de autoridade máxima, reservado exclusivamente ao Fundador e aos canais oficiais verificados da plataforma.',
    accentClass: 'text-[#0E7490] dark:text-[#A5F3FC]',
  },
};

export function resolveDisplayTier(input: {
  tier?: VerificationTier;
  verified?: boolean;
  isOfficial?: boolean;
}): VerificationTier {
  if (input.isOfficial) return 'platinum';
  if (input.tier && input.tier !== 'none') return input.tier;
  if (input.verified) return 'blue';
  return 'none';
}

function BadgeGlyph({
  tier,
  size = 16,
}: {
  tier: Exclude<VerificationTier, 'none'>;
  size?: number;
}) {
  const uid = useId().replace(/:/g, '');

  if (tier === 'blue') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2.2l2.35 1.85 2.95-.35 1.15 2.75 2.6 1.45-.65 2.9 1.45 2.6-2.15 2.05.35 2.95-2.85.85-1.65 2.45L12 20.6l-3.55 1.1-1.65-2.45-2.85-.85.35-2.95L2.15 13.4l1.45-2.6-.65-2.9 2.6-1.45L6.7 3.7l2.95.35L12 2.2z"
          fill="#1D9BF0"
        />
        <path
          d="M8.7 12.4l2.1 2.1 4.6-4.8"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (tier === 'monochrome') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2.2l2.35 1.85 2.95-.35 1.15 2.75 2.6 1.45-.65 2.9 1.45 2.6-2.15 2.05.35 2.95-2.85.85-1.65 2.45L12 20.6l-3.55 1.1-1.65-2.45-2.85-.85.35-2.95L2.15 13.4l1.45-2.6-.65-2.9 2.6-1.45L6.7 3.7l2.95.35L12 2.2z"
          fill="#F5F5F7"
          stroke="#0B0B0D"
          strokeWidth="1.1"
        />
        <path
          d="M8.7 12.4l2.1 2.1 4.6-4.8"
          stroke="#0B0B0D"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (tier === 'gold') {
    const gradId = `gold-${uid}`;
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="50%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
        </defs>
        <path
          d="M12 2.2l2.35 1.85 2.95-.35 1.15 2.75 2.6 1.45-.65 2.9 1.45 2.6-2.15 2.05.35 2.95-2.85.85-1.65 2.45L12 20.6l-3.55 1.1-1.65-2.45-2.85-.85.35-2.95L2.15 13.4l1.45-2.6-.65-2.9 2.6-1.45L6.7 3.7l2.95.35L12 2.2z"
          fill={`url(#${gradId})`}
        />
        <path
          d="M8.7 12.4l2.1 2.1 4.6-4.8"
          stroke="#181204"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  const platId = `plat-${uid}`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={platId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="35%" stopColor="#67E8F9" />
          <stop offset="70%" stopColor="#C4B5FD" />
          <stop offset="100%" stopColor="#00D18F" />
        </linearGradient>
      </defs>
      <path
        d="M12 1.8l2.5 1.95 3.1-.35 1.2 2.85 2.7 1.5-.65 3.05 1.5 2.7-2.25 2.15.35 3.05-2.95.9-1.7 2.55L12 21l-3.8 1.15-1.7-2.55-2.95-.9.35-3.05L1.65 13.5l1.5-2.7-.65-3.05 2.7-1.5 1.2-2.85 3.1.35L12 1.8z"
        fill={`url(#${platId})`}
      />
      <path
        d="M8.6 12.3l2.2 2.2 4.7-5"
        stroke="#08080A"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface VerifiedBadgeProps {
  tier?: VerificationTier;
  verified?: boolean;
  isOfficial?: boolean;
  size?: number;
  holderHandle?: string;
}

export function VerifiedBadge({
  tier,
  verified,
  isOfficial,
  size = 15,
  holderHandle,
}: VerifiedBadgeProps) {
  const [open, setOpen] = useState(false);
  const resolved = resolveDisplayTier({ tier, verified, isOfficial });
  if (resolved === 'none') return null;

  const meta = BADGE_TIER_META[resolved];

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title={meta.title}
        aria-label={`Badge info: ${meta.title}`}
        className="inline-flex shrink-0 items-center justify-center rounded-full transition hover:scale-110 active:scale-95"
      >
        <BadgeGlyph tier={resolved} size={size} />
      </button>

      {open && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-5 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs space-y-3 rounded-2xl bg-surface-1 p-5 text-center shadow-2xl hairline"
          >
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close badge info"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-2 text-text-3 hover:text-text"
              >
                <X size={14} strokeWidth={1.5} />
              </button>
            </div>

            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 hairline">
              <BadgeGlyph tier={resolved} size={28} />
            </div>

            <div>
              <div className={`text-sm font-bold ${meta.accentClass}`}>{meta.title}</div>
              {holderHandle && (
                <div className="mt-0.5 text-[11px] font-medium text-text-3">{holderHandle}</div>
              )}
            </div>

            <p className="text-xs leading-relaxed text-text-2">{meta.description}</p>

            <button
              type="button"
              onClick={() => setOpen(false)}
              className="liquid-glass-light min-h-[38px] w-full rounded-full py-2 text-xs font-semibold"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
}
