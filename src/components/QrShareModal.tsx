import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { APP_LOGO, getBrandName, type AuthUser } from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';

interface QrShareModalProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
}

const THEMES = [
  { id: 'classic', label: 'Claro', fg: '#132133', bg: '#FFFFFF' },
  { id: 'obsidian', label: 'Obsidiana', fg: '#F5F5F7', bg: '#131317' },
  { id: 'emerald', label: 'Esmeralda', fg: '#00D18F', bg: '#0B0B0D' },
] as const;

export function QrShareModal({ open, onClose, user }: QrShareModalProps) {
  const [themeId, setThemeId] = useState<'obsidian' | 'emerald' | 'classic'>('classic');
  const [copied, setCopied] = useState(false);

  const brandName = getBrandName();
  const activeTheme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];
  const profileUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?u=${encodeURIComponent(user.handle)}`
      : `https://synq.app/?u=${encodeURIComponent(user.handle)}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(profileUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Compartilhar Perfil">
      <div className="space-y-5 p-5 pb-8">
        <div
          className="mx-auto flex max-w-[290px] flex-col items-center rounded-3xl p-6 hairline transition-colors"
          style={{ backgroundColor: activeTheme.bg }}
        >
          <Avatar name={user.name} src={user.avatar} size={52} ring />
          <div
            className="mt-2.5 flex items-center gap-1.5 text-base font-bold tracking-tight"
            style={{ color: activeTheme.fg }}
          >
            <span>{user.name}</span>
            <VerifiedBadge
              tier={user.badgeTier}
              verified={user.verified}
              isOfficial={user.isOfficial}
              size={15}
              holderHandle={user.handle}
            />
          </div>
          <div
            className="mb-4 text-xs opacity-75"
            style={{ color: activeTheme.fg }}
          >
            {user.handle}
          </div>

          <div className="rounded-2xl p-3" style={{ backgroundColor: activeTheme.bg }}>
            <QRCodeSVG
              value={profileUrl}
              size={176}
              bgColor={activeTheme.bg}
              fgColor={activeTheme.fg}
              level="M"
            />
          </div>

          <div
            className="mt-3 flex items-center gap-1.5 text-[11px] font-medium opacity-85"
            style={{ color: activeTheme.fg }}
          >
            <img
              src={APP_LOGO}
              alt={brandName}
              className="h-4 w-4 rounded bg-black object-cover"
            />
            Escaneie para conectar no {brandName}
          </div>
        </div>

        {/* Style selector */}
        <div className="flex justify-center gap-2">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setThemeId(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition hairline ${
                themeId === t.id
                  ? 'bg-cta text-cta-text'
                  : 'bg-surface-2 text-text-2 hover:text-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Copy Profile Link */}
        <button
          type="button"
          onClick={copyLink}
          className="liquid-glass-light flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold transition active:scale-[0.99]"
        >
          {copied ? <Check size={16} strokeWidth={1.5} /> : <Copy size={16} strokeWidth={1.5} />}
          {copied ? 'Link do Perfil Copiado' : 'Copiar Link do Perfil'}
        </button>
      </div>
    </Sheet>
  );
}
