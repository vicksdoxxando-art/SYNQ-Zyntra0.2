import { useEffect, useState } from 'react';
import {
  Ban,
  BellOff,
  Check,
  Clock,
  Copy,
  Flag,
  Lock,
  Pencil,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { deleteChatThread, updateChatDetails, type ChatThread } from '@/store';
import { Sheet } from '@/components/Sheet';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import {
  computeConversationFingerprint,
  isPeerFingerprintVerified,
  setPeerFingerprintVerified,
} from '@/utils/e2ee';
import type { ReportTarget } from '@/components/ReportModal';

interface ChatDetailsSheetProps {
  open: boolean;
  onClose: () => void;
  chat: ChatThread | null;
  currentUserId?: string;
  peerPublicKey?: string;
  onChanged: () => void;
  onDeleted: () => void;
  onReport: (target: ReportTarget) => void;
}

export function ChatDetailsSheet({
  open,
  onClose,
  chat,
  currentUserId,
  peerPublicKey,
  onChanged,
  onDeleted,
  onReport,
}: ChatDetailsSheetProps) {
  const [nickname, setNickname] = useState('');
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [fpVerified, setFpVerified] = useState(false);
  const [copiedFp, setCopiedFp] = useState(false);

  useEffect(() => {
    if (chat) setNickname(chat.customNickname || '');
  }, [chat]);

  useEffect(() => {
    let active = true;
    setCopiedFp(false);
    if (!open || !chat || chat.isGroup || chat.isOfficial || !currentUserId || !peerPublicKey) {
      setFingerprint(null);
      setFpVerified(false);
      return;
    }
    void computeConversationFingerprint(currentUserId, peerPublicKey).then((fp) => {
      if (!active) return;
      setFingerprint(fp);
      setFpVerified(isPeerFingerprintVerified(chat.id, fp));
    });
    return () => {
      active = false;
    };
  }, [open, chat?.id, currentUserId, peerPublicKey]);

  if (!chat) return null;

  const disappearingMode = chat.disappearingMode ?? 'off';

  const saveNickname = () => {
    updateChatDetails(chat.id, { customNickname: nickname.trim() || undefined });
    onChanged();
  };

  return (
    <Sheet open={open} onClose={onClose} title="Detalhes e Defesa do Chat">
      <div className="space-y-4 p-4 pb-8">
        <div className="rounded-2xl bg-surface-2 p-3.5 hairline">
          <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-text-2">
            <Pencil size={13} strokeWidth={1.5} />
            Apelido Personalizado
          </label>
          <div className="flex gap-2">
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder={chat.peerName}
              maxLength={32}
              className="flex-1 rounded-xl bg-surface-3 px-3 py-2 text-xs text-white outline-none placeholder:text-text-3"
            />
            <button
              type="button"
              onClick={saveNickname}
              className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-[#132133]"
            >
              Salvar
            </button>
          </div>
        </div>

        {/* Mensagens Temporárias (Auto-destruição) */}
        {!chat.isOfficial && (
          <div className="space-y-2.5 rounded-2xl bg-surface-2 p-3.5 hairline">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <AnimatedIcon icon={Clock} size={13} className="text-[#2C647E]" />
                Mensagens Temporárias
              </span>
              <span className="text-[11px] font-medium text-up">
                {disappearingMode === 'off'
                  ? 'Desativado'
                  : disappearingMode === '24h'
                    ? 'Expira em 24h'
                    : 'Expira em 7 dias'}
              </span>
            </div>
            <p className="text-[11px] leading-snug text-text-3">
              Auto-destruição automática das mensagens antigas desta conversa.
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'off', label: 'Desativado' },
                  { id: '24h', label: '24 horas' },
                  { id: '7d', label: '7 dias' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    updateChatDetails(chat.id, { disappearingMode: opt.id });
                    onChanged();
                  }}
                  className={`rounded-xl py-1.5 text-[11px] font-semibold transition ${
                    disappearingMode === opt.id
                      ? 'bg-white text-[#132133]'
                      : 'liquid-glass-btn text-[#526B7E] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Verificação de Segurança E2EE (Fingerprint) */}
        {!chat.isGroup && !chat.isOfficial && (
          <div className="space-y-2.5 rounded-2xl bg-surface-2 p-3.5 hairline">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <AnimatedIcon icon={ShieldCheck} size={14} className="text-up" />
                Verificação de Segurança E2EE
              </span>
              {fpVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-up/15 px-2 py-0.5 text-[10px] font-semibold text-up">
                  <Check size={10} strokeWidth={1.5} /> Verificada
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] text-[#526B7E]">
                  <Lock size={10} strokeWidth={1.5} /> ECDH P-256
                </span>
              )}
            </div>

            {fingerprint ? (
              <>
                <p className="text-[11px] leading-snug text-text-3">
                  Compare este código único (fingerprint) com {chat.customNickname || chat.peerName} para confirmar a criptografia ponta a ponta:
                </p>
                <div className="rounded-xl bg-[#0B0B0D] p-3 font-mono text-[11px] leading-relaxed tracking-wider text-white/95 hairline">
                  {fingerprint}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(fingerprint);
                      setCopiedFp(true);
                    }}
                    className="liquid-glass-btn flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-[11px] font-semibold text-[#FFFFFF]"
                  >
                    <AnimatedIcon icon={copiedFp ? Check : Copy} size={12} />
                    {copiedFp ? 'Copiado' : 'Copiar código'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !fpVerified;
                      setPeerFingerprintVerified(chat.id, fingerprint, next);
                      setFpVerified(next);
                    }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-[11px] font-semibold transition ${
                      fpVerified
                        ? 'bg-up/20 text-up hairline'
                        : 'liquid-glass-accent text-[#FFFFFF]'
                    }`}
                  >
                    <AnimatedIcon icon={ShieldCheck} size={12} />
                    {fpVerified ? 'Verificada ✓' : 'Marcar Verificada'}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[11px] leading-relaxed text-text-3">
                A chave pública E2EE deste contato ainda está sendo sincronizada ou a conta não possui chave registrada nesta sessão.
              </p>
            )}
          </div>
        )}

        <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl bg-surface-2 hairline">
          <button
            type="button"
            onClick={() => {
              updateChatDetails(chat.id, { muted: !chat.muted });
              onChanged();
            }}
            className="flex w-full items-center justify-between px-4 py-3.5 text-xs font-medium text-white hover:bg-white/5"
          >
            <span className="flex items-center gap-2.5">
              <AnimatedIcon icon={BellOff} size={15} className="text-[#526B7E]" />
              Silenciar Notificações
            </span>
            <span className={chat.muted ? 'text-up font-semibold' : 'text-text-3'}>
              {chat.muted ? 'Silenciado' : 'Desativado'}
            </span>
          </button>

          {!chat.isOfficial && (
            <button
              type="button"
              onClick={() => {
                updateChatDetails(chat.id, { blocked: !chat.blocked });
                onChanged();
              }}
              className="flex w-full items-center justify-between px-4 py-3.5 text-xs font-medium text-white hover:bg-white/5"
            >
              <span className="flex items-center gap-2.5">
                <AnimatedIcon icon={Ban} size={15} className="text-down" />
                {chat.blocked ? 'Desbloquear Usuário' : 'Bloquear Usuário'}
              </span>
              <span className={chat.blocked ? 'text-down font-semibold' : 'text-text-3'}>
                {chat.blocked ? 'Bloqueado' : 'Ativo'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onReport({
                targetType: 'chat',
                targetId: chat.id,
                targetUserId: chat.peerId,
                targetHandle: chat.peerHandle,
                contentPreview:
                  chat.messages[chat.messages.length - 1]?.text || `Chat com ${chat.peerName}`,
              });
            }}
            className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-xs font-medium text-white hover:bg-white/5"
          >
            <AnimatedIcon icon={Flag} size={15} className="text-[#526B7E]" />
            Denunciar Chat
          </button>

          {!chat.isOfficial && (
            <button
              type="button"
              onClick={() => {
                deleteChatThread(chat.id);
                onClose();
                onDeleted();
              }}
              className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-xs font-medium text-down hover:bg-white/5"
            >
              <AnimatedIcon icon={Trash2} size={15} />
              Excluir Chat
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
