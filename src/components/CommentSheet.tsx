import { useState } from 'react';
import { Heart, Send } from 'lucide-react';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { addComment, type Post, type AuthUser } from '@/store';
import { formatCount, timeAgo } from '@/utils/format';

interface CommentSheetProps {
  open: boolean;
  onClose: () => void;
  post: Post | null;
  user: AuthUser;
  onChanged: () => void;
}

export function CommentSheet({ open, onClose, post, user, onChanged }: CommentSheetProps) {
  const [text, setText] = useState('');
  const [likedComments, setLikedComments] = useState<Set<string>>(new Set());

  if (!post) return null;

  const submit = () => {
    if (!text.trim()) return;
    addComment(post.id, {
      authorId: user.id,
      author: user.name,
      handle: user.handle,
      text: text.trim(),
    });
    setText('');
    onChanged();
  };

  const toggleCommentLike = (id: string) => {
    setLikedComments((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Sheet open={open} onClose={onClose} title="Comentários">
      <div className="flex flex-col" style={{ minHeight: '40vh' }}>
        <div className="thin-scroll flex-1 overflow-y-auto px-4 py-3" style={{ maxHeight: '52vh' }}>
          {post.comments.length === 0 && (
            <p className="py-10 text-center text-sm text-text-3">Nenhum comentário ainda. Seja o primeiro.</p>
          )}
          <div className="space-y-4">
            {post.comments.map((c) => {
              const liked = likedComments.has(c.id);
              return (
                <div key={c.id} className="flex gap-3">
                  <Avatar name={c.author} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[14px] font-semibold text-text">{c.handle}</span>
                      <span className="text-[12px] text-text-3">{timeAgo(c.createdAt)}</span>
                    </div>
                    <p className="text-[14px] leading-snug text-text">{c.text}</p>
                  </div>
                  <button
                    onClick={() => toggleCommentLike(c.id)}
                    aria-label="Curtir comentário"
                    className="flex min-h-[36px] min-w-[36px] flex-col items-center justify-center gap-0.5 pt-1"
                  >
                    <Heart size={15} className={liked ? 'text-down' : 'text-text-3'} fill={liked ? 'currentColor' : 'none'} />
                    <span className="text-[11px] tabular-nums text-text-3">{formatCount(c.likes + (liked ? 1 : 0))}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="hairline-t flex items-center gap-2 p-3">
          <Avatar name={user.name} src={user.avatar} size={32} />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="Adicionar comentário…"
            className="flex-1 rounded-full bg-surface-2 px-4 py-2.5 text-[14px] text-text outline-none placeholder:text-text-3"
          />
          <button
            onClick={submit}
            disabled={!text.trim()}
            aria-label="Enviar comentário"
            className="flex h-9 w-9 items-center justify-center rounded-full text-white disabled:opacity-30"
          >
            <Send size={18} />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
