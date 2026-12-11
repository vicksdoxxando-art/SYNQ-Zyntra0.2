import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  maxHeight?: string;
  zIndexClass?: string;
}

export function Sheet({
  open,
  onClose,
  children,
  title,
  maxHeight = '88dvh',
  zIndexClass = 'z-50',
}: SheetProps) {
  useEffect(() => {
    if (open) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = prev; };
    }
  }, [open]);

  if (!open) return null;

  const content = (
    <div className={`fixed inset-0 ${zIndexClass} flex flex-col justify-end md:items-center md:justify-center md:p-4`}>
      <div className="animate-fade-in absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <div
        className="animate-sheet-up relative z-10 mx-auto w-full max-w-md rounded-t-2xl bg-surface-1 pb-[env(safe-area-inset-bottom)] hairline md:max-w-xl md:rounded-2xl md:pb-0"
        style={{ maxHeight }}
      >
        <div className="flex items-center justify-between px-4 pt-3 pb-2 hairline-b">
          <div className="w-9" />
          <span className="truncate text-[15px] font-semibold text-text">{title}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-10 w-10 items-center justify-center rounded-full text-text-2 touch-manipulation hover:bg-surface-2 hover:text-text"
          >
            <X size={18} strokeWidth={1.5} />
          </button>
        </div>
        <div
          className="thin-scroll overscroll-contain overflow-y-auto"
          style={{ maxHeight: 'calc(' + maxHeight + ' - 52px)' }}
        >
          {children}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
