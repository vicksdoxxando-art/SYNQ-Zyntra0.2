import { useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { getBrandName, submitReport, type AuthUser, type ReportTargetType } from '@/store';
import { Sheet } from '@/components/Sheet';

export interface ReportTarget {
  targetType: ReportTargetType;
  targetId: string;
  targetUserId: string;
  targetHandle: string;
  contentPreview: string;
}

interface ReportModalProps {
  open: boolean;
  target: ReportTarget | null;
  reporter: AuthUser;
  onClose: () => void;
  onSubmitted: () => void;
}

const REASONS = [
  'Spam ou comportamento automatizado (bot)',
  'Assédio ou discurso de ódio',
  'Falsidade ideológica / perfil falso',
  'Mídia imprópria ou não autorizada',
  'Violação de direitos autorais / DMCA',
];

export function ReportModal({ open, target, reporter, onClose, onSubmitted }: ReportModalProps) {
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);

  if (!target) return null;

  const submit = () => {
    submitReport({
      targetType: target.targetType,
      targetId: target.targetId,
      targetUserId: target.targetUserId,
      targetHandle: target.targetHandle,
      reporterId: reporter.id,
      reporterHandle: reporter.handle,
      reason: note.trim() ? `${reason} — ${note.trim()}` : reason,
      contentPreview: target.contentPreview,
    });
    setDone(true);
    onSubmitted();
    window.setTimeout(() => {
      setDone(false);
      setNote('');
      onClose();
    }, 900);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Denunciar">
      <div className="space-y-4 p-4 pb-8">
        {done ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-up/15 text-up">
              <Check size={22} />
            </span>
            <p className="text-sm font-semibold text-text">Denúncia enviada ao Painel do Fundador</p>
            <p className="text-xs text-text-2">Obrigado por ajudar a manter a {getBrandName()} segura.</p>
          </div>
        ) : (
          <>
            <div className="flex items-start gap-2.5 rounded-xl bg-surface-2 p-3 hairline">
              <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-down" />
              <div className="min-w-0 text-xs">
                <div className="font-semibold text-text">
                  Denunciando {target.targetType} de {target.targetHandle}
                </div>
                <p className="mt-0.5 truncate text-text-2">{target.contentPreview}</p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-text-2">Selecione o Motivo</div>
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs transition hairline ${
                    reason === r
                      ? 'bg-cta text-cta-text font-semibold'
                      : 'bg-surface-2 text-text hover:bg-surface-3'
                  }`}
                >
                  <span>{r}</span>
                  {reason === r && <Check size={14} />}
                </button>
              ))}
            </div>

            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Detalhes opcionais para análise do Fundador…"
              rows={2}
              maxLength={200}
              className="w-full resize-none rounded-xl bg-surface-2 p-3 text-xs text-text outline-none placeholder:text-text-3"
            />

            <button
              type="button"
              onClick={submit}
              className="flex min-h-[44px] w-full items-center justify-center rounded-full bg-down py-3 text-sm font-semibold text-white transition active:scale-[0.99]"
            >
              Enviar Denúncia
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}
