import { useEffect, useState } from 'react';
import { APP_LOGO, getBrandName } from '@/store';

interface AppIntroOverlayProps {
  reducedMotion?: boolean;
  onFinish: () => void;
}

export function AppIntroOverlay({ reducedMotion = false, onFinish }: AppIntroOverlayProps) {
  const [phase, setPhase] = useState<'enter' | 'ready' | 'exit'>('enter');
  const brand = getBrandName();

  useEffect(() => {
    const prefersReduced =
      reducedMotion ||
      (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    if (prefersReduced) {
      const quickTimer = window.setTimeout(() => onFinish(), 220);
      return () => window.clearTimeout(quickTimer);
    }

    const readyTimer = window.setTimeout(() => setPhase('ready'), 40);
    const exitTimer = window.setTimeout(() => setPhase('exit'), 1280);
    const doneTimer = window.setTimeout(() => onFinish(), 1620);

    return () => {
      window.clearTimeout(readyTimer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [reducedMotion, onFinish]);

  return (
    <div
      role="status"
      aria-label={`Iniciando ${brand}`}
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center bg-bg px-6 transition-opacity duration-300 ease-out ${
        phase === 'exit' ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Orbital Emblem */}
      <div className="relative flex flex-col items-center">
        <div className="relative flex h-28 w-28 items-center justify-center">
          <div
            className={`absolute inset-0 rounded-full border border-accent/25 transition-all duration-700 ease-out ${
              phase === 'enter' ? 'scale-75 opacity-0' : 'scale-100 opacity-100'
            }`}
          />
          <div
            className={`absolute -inset-3 rounded-full border border-accent-soft/35 transition-all duration-1000 ease-out ${
              phase === 'enter' ? 'scale-50 opacity-0' : 'scale-110 opacity-70'
            }`}
          />
          <div
            className={`relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-3xl bg-[#132133] shadow-2xl hairline transition-all duration-500 ease-out ${
              phase === 'enter' ? 'scale-90 opacity-0' : 'scale-100 opacity-100'
            }`}
          >
            <img
              src={APP_LOGO}
              alt={brand}
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        <h1
          className={`mt-5 text-2xl font-extrabold tracking-[0.22em] text-text transition-all duration-500 ease-out ${
            phase === 'enter' ? 'translate-y-2 opacity-0' : 'translate-y-0 opacity-100'
          }`}
        >
          {brand}
        </h1>
        <p
          className={`mt-1.5 text-xs font-medium text-text-3 transition-all delay-100 duration-500 ease-out ${
            phase === 'enter' ? 'translate-y-1.5 opacity-0' : 'translate-y-0 opacity-100'
          }`}
        >
          Social · Takes · Mensagens · Cripto
        </p>

        {/* Subtle progress bar */}
        <div className="mt-6 h-0.5 w-28 overflow-hidden rounded-full bg-surface-3">
          <div
            className={`h-full rounded-full bg-accent transition-all duration-[1150ms] ease-out ${
              phase === 'enter' ? 'w-0' : 'w-full'
            }`}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          setPhase('exit');
          window.setTimeout(() => onFinish(), 180);
        }}
        className="mt-10 rounded-full px-4 py-1.5 text-[11px] font-medium text-text-3 transition hover:text-text"
      >
        Pular
      </button>
    </div>
  );
}
