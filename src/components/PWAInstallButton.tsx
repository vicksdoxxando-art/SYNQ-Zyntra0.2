import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { APP_LOGO, getBrandName } from '@/store';
import { usePWAInstall } from '@/hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const brandName = getBrandName();

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'liquid-glass-btn flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-text'
            : 'flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-text hover:bg-surface-3/40'
        }
      >
        <span className="flex items-center gap-2.5">
          <img src={APP_LOGO} alt={brandName} className="h-5 w-5 rounded bg-[#132133] object-cover" />
          <span>Instalar App ({brandName})</span>
        </span>
        <Download size={15} strokeWidth={1.5} className="text-accent" />
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'liquid-glass-btn flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-text'
              : 'flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-text hover:bg-surface-3/40'
          }
        >
          <span className="flex items-center gap-2.5">
            <img src={APP_LOGO} alt={brandName} className="h-5 w-5 rounded bg-[#132133] object-cover" />
            <span>Adicionar à Tela Inicial</span>
          </span>
          <Smartphone size={15} strokeWidth={1.5} className="text-accent" />
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-5 backdrop-blur-sm">
            <div className="w-full max-w-xs space-y-3 rounded-2xl bg-surface-1 p-5 shadow-2xl hairline">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <img
                    src={APP_LOGO}
                    alt={brandName}
                    className="h-9 w-9 rounded-xl bg-[#132133] object-cover hairline"
                  />
                  <h3 className="text-sm font-bold text-text">Instalar {brandName}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-2 text-text-3 hover:text-text"
                >
                  <X size={14} strokeWidth={1.5} />
                </button>
              </div>
              <p className="text-xs leading-relaxed text-text-2">
                1. Toque no botão <strong className="text-text">Compartilhar</strong> do Safari.
                <br />
                2. Role para baixo e toque em{' '}
                <strong className="text-text">Adicionar à Tela de Início</strong> para usar a logo da {brandName} como ícone do app.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="liquid-glass-light w-full rounded-full py-2 text-xs font-semibold"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
