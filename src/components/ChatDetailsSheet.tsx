import { useEffect, useState } from 'react';
import { Ban, BellOff, Flag, Pencil, Trash2 } from 'lucide-react';
import { deleteChatThread, updateChatDetails, type ChatThread } from '@/store';
import { Sheet } from '@/components/Sheet';
import type { ReportTarget } from '@/components/ReportModal';

interface ChatDetailsSheetProps {
  open: boolean;
  onClose: () => void;
  chat: ChatThread | null;
  onChanged: () => void;
  onDeleted: () => void;
  onReport: (target: ReportTarget) => void;
}

export function ChatDetailsSheet({
  open,
  onClose,
  chat,
  onChanged,
  onDeleted,
  onReport,
}: ChatDetailsSheetProps) {
  const [nickname, setNickname] = useState('');

  useEffect(() => {
    if (chat) setNickname(chat.customNickname || '');
  }, [chat]);

  if (!chat) return null;

  const saveNickname = () => {
    updateChatDetails(chat.id, { customNickname: nickname.trim() || undefined });
    onChanged();
  };

  return (
    <Sheet open={open} onClose={onClose} title="Detalhes do chat">
      <div className="space-y-4 p-4 pb-8">
        <div className="rounded-2xl bg-surface-2 p-3.5 hairline">
          <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-text-2">
            <Pencil size={13} />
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
              className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-black"
            >
              Salvar
            </button>
          </div>
        </div>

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
              <BellOff size={15} className="text-text-2" />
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
                <Ban size={15} className="text-down" />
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
            <Flag size={15} className="text-text-2" />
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
              <Trash2 size={15} />
              Excluir Chat
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
