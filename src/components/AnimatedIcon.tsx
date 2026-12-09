import type { LucideIcon } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';

export type AnimatedIconVariant = 'tap' | 'pulse' | 'send' | 'ring' | 'spin';

interface AnimatedIconProps {
  icon: LucideIcon;
  variant?: AnimatedIconVariant;
  active?: boolean;
  alert?: boolean;
  size?: number;
  strokeWidth?: number;
  fill?: string;
  className?: string;
  wrapperClassName?: string;
}

const FAST_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 24,
  mass: 0.7,
};

export function AnimatedIcon({
  icon: Icon,
  variant = 'tap',
  active = false,
  alert = false,
  size = 18,
  strokeWidth,
  fill = 'none',
  className = '',
  wrapperClassName = '',
}: AnimatedIconProps) {
  const reducedMotion = useReducedMotion();
  const resolvedStroke = strokeWidth ?? (size >= 22 ? 1.4 : 1.5);

  if (reducedMotion) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center ${wrapperClassName}`}>
        <Icon size={size} strokeWidth={resolvedStroke} fill={fill} className={className} />
      </span>
    );
  }

  let animateProps: Record<string, unknown> = {};
  let whileHoverProps: Record<string, unknown> = { scale: 1.08 };
  let whileTapProps: Record<string, unknown> = { scale: 0.85 };
  let transitionProps: Record<string, unknown> = FAST_SPRING;

  if (variant === 'pulse') {
    animateProps = active ? { scale: [1, 1.26, 0.96, 1] } : { scale: 1 };
    whileHoverProps = { scale: 1.1 };
    whileTapProps = { scale: 0.82 };
    transitionProps = active
      ? { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
      : FAST_SPRING;
  } else if (variant === 'send') {
    whileHoverProps = { scale: 1.08, x: 1.5, y: -1.5 };
    whileTapProps = { scale: 0.85, x: 4.5, y: -4.5 };
    transitionProps = { type: 'spring', stiffness: 520, damping: 22, mass: 0.65 };
  } else if (variant === 'ring') {
    animateProps = alert
      ? { rotate: [0, -14, 14, -10, 8, -4, 0] }
      : { rotate: 0 };
    whileHoverProps = { rotate: [0, -12, 12, -8, 4, 0], scale: 1.08 };
    whileTapProps = { scale: 0.86, rotate: -14 };
    transitionProps = alert
      ? { duration: 0.55, ease: 'easeInOut' }
      : { duration: 0.38, ease: 'easeInOut' };
  } else if (variant === 'spin') {
    whileHoverProps = { rotate: 45, scale: 1.08 };
    whileTapProps = { scale: 0.85, rotate: 90 };
    transitionProps = { type: 'spring', stiffness: 360, damping: 20 };
  }

  return (
    <motion.span
      aria-hidden="true"
      animate={animateProps as never}
      whileHover={whileHoverProps as never}
      whileTap={whileTapProps as never}
      transition={transitionProps as never}
      className={`inline-flex shrink-0 items-center justify-center ${wrapperClassName}`}
    >
      <Icon size={size} strokeWidth={resolvedStroke} fill={fill} className={className} />
    </motion.span>
  );
}
