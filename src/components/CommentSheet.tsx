import { useRef, useState } from 'react';
import { Check, Copy, CornerDownRight, Heart, Send, Trash2 } from 'lucide-react';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import {
  addComment,
  buildNewUser,
  canModerateUsers,
  deleteComment,
  OFFICIAL_AVATAR,
  resolveBadgeTier,
  toggleCommentLike,
  type AuthUser,
  type Post,
} from '@/store';
import { formatCount, timeAgo } from '@/utils/format';
import { sanitizeRenderText, sanitizeTextInput } from '@/utils/sanitize';

interface CommentSheetProps {
  open: boolean;
  onClose: () => void;
  post: Post | null;
  user: AuthUser;
  accounts: AuthUser[];
  onChanged: () => void;
  onSelectAccount?: (account: AuthUser) => void;
  zIndexClass?: string;
}

export function CommentSheet({
  open,
  onClose,
  post,
  user,
  accounts,
  onChanged,
  onSelectAccount,
  zIndexClass = 'z-[60]',
}: CommentSheetProps) {
  const [text, setText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  if (!post) return null;

  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const accountByHandle = new Map(accounts.map((a) => [a.handle.toLowerCase(), a]));
  const isModerator = canModerateUsers(user) || Boolean(user.isOfficial);

  const submit = () => {
    const cleanText = sanitizeTextInput(text, 1000);
    if (!cleanText.trim()) return;
    addComment(post.id, {
      authorId: user.id,
      author: user.name,
      handle: user.handle,
      text: cleanText,
    });
    setText('');
    onChanged();
  };

  const handleToggleCommentLike = (commentId: string) => {
    toggleCommentLike(post.id, commentId, user.id);
    onChanged();
  };

  const handleCopyComment = async (commentId: string, commentText: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(commentText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = commentText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedId(commentId);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === commentId ? null : prev));
      }, 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleReplyComment = (handle: string) => {
    const mention = handle.startsWith('@') ? `${handle} ` : `@${handle} `;
    setText((prev) => (prev.startsWith(mention) ? prev : `${mention}${prev}`));
    inputRef.current?.focus();
  };

  const handleDeleteComment = (commentId: string) => {
    if (confirmDeleteId !== commentId) {
      setConfirmDeleteId(commentId);
      window.setTimeout(() => {
        setConfirmDeleteId((prev) => (prev === commentId ? null : prev));
      }, 3000);
      return;
    }
    deleteComment(post.id, commentId, user.id);
    setConfirmDeleteId(null);
    onChanged();
  };

  return (
    <Sheet open={open} onClose={onClose} title="Comentários" zIndexClass={zIndexClass}>
      <div className="flex flex-col" style={{ minHeight: '40vh' }}>
        <div className="thin-scroll flex-1 overflow-y-auto px-4 py-3" style={{ maxHeight: '52vh' }}>
          {post.comments.length === 0 && (
            <p className="py-10 text-center text-sm text-text-3">
              Nenhum comentário ainda. Seja o primeiro.
            </p>
          )}
          <div className="space-y-4">
            {post.comments.map((c) => {
              const normalizedHandle = (c.handle || '').toLowerCase();
              const handleMatched = accountByHandle.get(normalizedHandle);
              const liveAuthor = handleMatched?.isOfficial
                ? handleMatched
                : accountById.get(c.authorId) ?? handleMatched;
              const isOfficial = Boolean(
                liveAuthor?.isOfficial ?? c.isOfficial ?? normalizedHandle.startsWith('@synq.')
              );
              const displayName = sanitizeRenderText(liveAuthor?.name || c.author || 'Usuário SYNQ');
              const displayHandle = sanitizeRenderText(liveAuthor?.handle || c.handle || '@synq');
              const avatarSrc =
                liveAuthor?.avatar ?? c.authorAvatar ?? (isOfficial ? OFFICIAL_AVATAR : undefined);
              const badgeTier = liveAuthor
                ? resolveBadgeTier(liveAuthor)
                : isOfficial
                  ? 'platinum'
                  : c.authorBadgeTier ?? (c.authorVerified ? 'blue' : 'none');
              const liked = (c.likedByIds || []).includes(user.id);
              const likesCount = Math.max(Number(c.likes || 0), (c.likedByIds || []).length);
              const canDelete =
                c.authorId === user.id || isModerator || (Boolean(user.isOfficial) && isOfficial);
              const inspectTarget: AuthUser | null =
                liveAuthor ??
                (onSelectAccount
                  ? {
                      ...buildNewUser({
                        id: c.authorId,
                        name: displayName,
                        handle: displayHandle,
                        isOfficial,
                      }),
                      avatar: avatarSrc,
                      badgeTier,
                      verified: badgeTier !== 'none',
                    }
                  : null);
              const canInspect = Boolean(inspectTarget && onSelectAccount);

              return (
                <div key={c.id} className="flex gap-3">
                  <button
                    type="button"
                    disabled={!canInspect}
                    onClick={() => inspectTarget && onSelectAccount?.(inspectTarget)}
                    aria-label={`Ver perfil de ${displayName}`}
                    className={`shrink-0 self-start ${canInspect ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    <Avatar
                      name={displayName}
                      src={avatarSrc}
                      size={36}
                      ring={isOfficial}
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!canInspect}
                        onClick={() => inspectTarget && onSelectAccount?.(inspectTarget)}
                        className={`truncate text-left text-[13px] font-semibold text-text ${
                          canInspect ? 'cursor-pointer hover:underline' : 'cursor-default'
                        }`}
                      >
                        {displayName}
                      </button>
                      <VerifiedBadge
                        tier={badgeTier}
                        verified={badgeTier !== 'none'}
                        isOfficial={isOfficial}
                        size={13}
                        holderHandle={displayHandle}
                      />
                      {isOfficial && (
                        <span className="rounded bg-up/15 px-1.5 py-0.5 text-[9px] font-semibold text-up">
                          Oficial
                        </span>
                      )}
                      <span className="truncate text-[12px] text-text-3">{displayHandle}</span>
                      <span className="text-[11px] text-text-3">· {timeAgo(c.createdAt)}</span>
                    </div>
                    <p className="mt-0.5 break-words text-[14px] leading-snug text-text select-text">
                      {sanitizeRenderText(c.text)}
                    </p>

                    <div className="mt-1.5 flex items-center gap-3 text-[11px] text-text-3">
                      <button
                        type="button"
                        onClick={() => handleReplyComment(displayHandle)}
                        className="flex items-center gap-1 transition hover:text-text"
                      >
                        <CornerDownRight size={11} strokeWidth={1.5} />
                        Responder
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyComment(c.id, c.text)}
                        className="flex items-center gap-1 transition hover:text-text"
                      >
                        {copiedId === c.id ? (
                          <>
                            <Check size={11} className="text-up" />
                            <span className="text-up">Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy size={11} />
                            Copiar
                          </>
                        )}
                      </button>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(c.id)}
                          className={`flex items-center gap-1 transition ${
                            confirmDeleteId === c.id
                              ? 'font-semibold text-down'
                              : 'hover:text-down'
                          }`}
                        >
                          <Trash2 size={11} />
                          {confirmDeleteId === c.id ? 'Confirmar exclusão' : 'Apagar'}
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleCommentLike(c.id)}
                    aria-label="Curtir comentário"
                    className="flex min-h-[36px] min-w-[36px] shrink-0 flex-col items-center justify-center gap-0.5 self-start pt-1"
                  >
                    <Heart
                      size={15}
                      className={liked ? 'text-down' : 'text-text-3'}
                      fill={liked ? 'currentColor' : 'none'}
                    />
                    <span className="text-[11px] tabular-nums text-text-3">
                      {formatCount(likesCount)}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="hairline-t flex items-center gap-2 p-3">
          <Avatar name={user.name} src={user.avatar} size={32} ring={Boolean(user.isOfficial)} />
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="Adicionar comentário…"
            className="flex-1 rounded-full bg-surface-2 px-4 py-2.5 text-[14px] text-text outline-none placeholder:text-text-3"
          />
          <button
            type="button"
            onClick={submit}
            disabled={!text.trim()}
            aria-label="Enviar comentário"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-cta text-cta-text disabled:opacity-30"
          >
            <Send size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
