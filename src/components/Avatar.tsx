import { useMemo } from 'react';

interface AvatarProps {
  name: string;
  src?: string;
  size?: number;
  className?: string;
  ring?: boolean;
  speaking?: boolean;
}

const PALETTE = [
  ['#3a3a3c', '#1c1c1e'],
  ['#2c2c3a', '#16161e'],
  ['#3a2c2c', '#1e1616'],
  ['#2c3a32', '#161e18'],
  ['#3a332c', '#1e1a16'],
  ['#2c323a', '#161a1e'],
];

function hash(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h << 5) - h + str.charCodeAt(i);
  return Math.abs(h);
}

function initials(name: string): string {
  const p = name.trim().split(/\s+/);
  if (!p[0]) return 'N';
  if (p.length === 1) return p[0].slice(0, 2).toUpperCase();
  return (p[0][0] + p[p.length - 1][0]).toUpperCase();
}

export function Avatar({ name, src, size = 44, className = '', ring = false, speaking = false }: AvatarProps) {
  const [from, to] = useMemo(() => PALETTE[hash(name) % PALETTE.length], [name]);
  const inner = (
    <div
      className="flex h-full w-full items-center justify-center rounded-full font-medium text-white/80"
      style={{ background: `linear-gradient(140deg, ${from}, ${to})`, fontSize: size * 0.34 }}
    >
      {src ? (
        <img src={src} alt={name} referrerPolicy="no-referrer" className="h-full w-full rounded-full object-cover" />
      ) : (
        initials(name)
      )}
    </div>
  );
  if (ring) {
    return (
      <div
        className={`relative shrink-0 aspect-square rounded-full p-[2.5px] ${speaking ? 'animate-speaking' : ''} ${className}`}
        style={{ background: 'linear-gradient(135deg, #00D18F, #F5F5F7 55%, #52525B)' }}
      >
        <div
          style={{ width: size, height: size }}
          className="aspect-square overflow-hidden rounded-full bg-[#0B0B0D] p-[2px]"
        >
          <div className="h-full w-full overflow-hidden rounded-full bg-black">
            {inner}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      style={{ width: size, height: size, minWidth: size, minHeight: size }}
      className={`shrink-0 aspect-square overflow-hidden rounded-full ${className}`}
    >
      {inner}
    </div>
  );
}

/* Fallback gradient cover for media-less posts — matte, not neon */
interface CoverProps {
  seed: string;
  className?: string;
  children?: React.ReactNode;
}
export function MatteCover({ seed, className = '', children }: CoverProps) {
  const [from, to] = useMemo(() => PALETTE[hash(seed) % PALETTE.length], [seed]);
  return (
    <div className={`relative overflow-hidden ${className}`} style={{ background: `linear-gradient(150deg, ${from}, ${to})` }}>
      <div className="pointer-events-none absolute inset-0 opacity-[0.04] [background-image:radial-gradient(circle_at_30%_20%,#fff,transparent_40%)]" />
      {children}
    </div>
  );
}
