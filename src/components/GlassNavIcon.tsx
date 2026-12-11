import { motion } from 'framer-motion';

export type GlassNavIconName =
  | 'feed'
  | 'takes'
  | 'music'
  | 'chat'
  | 'crypto'
  | 'profile'
  | 'notifications'
  | 'settings'
  | 'moderation';

export const GLASS_ICON_SHEET_URL =
  '/assets/aistudio/Conjunto_de__cones_Neon_em_Vidro_a4dfb627.png';

const SHEET_W = 1536;
const SHEET_H = 1024;
const CROP_BOX = 268;

const BG_SIZE = `${((SHEET_W / CROP_BOX) * 100).toFixed(4)}% ${((SHEET_H / CROP_BOX) * 100).toFixed(4)}%`;

const CENTERS: Record<GlassNavIconName, [number, number]> = {
  feed: [458.0, 179.5],
  takes: [773.0, 182.5],
  music: [1086.0, 179.0],
  chat: [457.0, 481.0],
  crypto: [773.0, 485.0],
  profile: [1090.5, 482.5],
  notifications: [458.0, 787.0],
  settings: [775.0, 788.5],
  moderation: [1091.0, 788.0],
};

function getBgPosition(name: GlassNavIconName): string {
  const [cx, cy] = CENTERS[name];
  const xLeft = cx - CROP_BOX / 2;
  const yTop = cy - CROP_BOX / 2;
  const px = (xLeft / (SHEET_W - CROP_BOX)) * 100;
  const py = (yTop / (SHEET_H - CROP_BOX)) * 100;
  return `${px.toFixed(4)}% ${py.toFixed(4)}%`;
}

interface GlassNavIconProps {
  name: GlassNavIconName;
  size?: number;
  active?: boolean;
  className?: string;
}

export function GlassNavIcon({
  name,
  size = 24,
  active = false,
  className = '',
}: GlassNavIconProps) {
  return (
    <motion.span
      aria-hidden="true"
      whileHover={{ scale: 1.08 }}
      whileTap={{ scale: 0.88 }}
      transition={{ type: 'spring', stiffness: 520, damping: 28, mass: 0.55 }}
      className={`inline-block shrink-0 overflow-hidden rounded-[26%] bg-[#03060C] bg-no-repeat shadow-sm transition-[opacity,filter,box-shadow] duration-150 ${
        active
          ? 'ring-2 ring-accent/85 shadow-[0_2px_10px_rgba(44,100,126,0.35)] brightness-110'
          : 'ring-1 ring-black/15 dark:ring-white/15 opacity-92 hover:opacity-100'
      } ${className}`}
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${GLASS_ICON_SHEET_URL})`,
        backgroundSize: BG_SIZE,
        backgroundPosition: getBgPosition(name),
      }}
    />
  );
}
