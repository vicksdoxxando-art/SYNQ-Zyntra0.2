import { useEffect } from 'react';
import { X } from 'lucide-react';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  maxHeight?: string;
}

export function Sheet({ open, onClose, children, title, maxHeight = '85vh' }: SheetProps) {
  useEffect(() => {
    if (open) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = prev; };
    }
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      <div className="animate-fade-in absolute inset-0 bg-black/60" onClick={onClose} />
      <div
        className="animate-sheet-up relative z-10 mx-auto w-full max-w-md rounded-t-2xl bg-surface-1 hairline-b"
        style={{ maxHeight }}
      >
        <div className="flex items-center justify-between px-4 pt-3 pb-2 hairline-b">
          <div className="w-8" />
          <span className="text-[15px] font-semibold text-text">{title}</span>
          <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full text-text-2 hover:bg-white/5">
            <X size={18} />
          </button>
        </div>
        <div className="thin-scroll overflow-y-auto" style={{ maxHeight: 'calc(' + maxHeight + ' - 48px)' }}>
          {children}
        </div>
      </div>
    </div>
  );
}
