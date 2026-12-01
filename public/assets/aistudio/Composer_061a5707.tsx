import { useRef, useState } from 'react';
import { Image as ImageIcon, Film, Hash, X, Send } from 'lucide-react';
import { prepareFile, createPost, type PreparedMedia } from '@/store';
import type { AuthUser } from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';

interface ComposerProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onPosted: () => void;
}

export function Composer({ open, onClose, user, onPosted }: ComposerProps) {
  const [caption, setCaption] = useState('');
  const [media, setMedia] = useState<PreparedMedia | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<'reel' | 'post'>('reel');
  const fileRef = useRef<HTMLInputElement>(null);

  const pickFile = () => fileRef.current?.click();

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const prepared = await prepareFile(file);
      setMedia(prepared);
      if (prepared.kind === 'video') setKind('reel');
    } catch {
      setError('Could not load that file. Try another image or video.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const submit = () => {
    if (!caption.trim() && !media) return;
    createPost({
      authorId: user.id,
      authorName: user.name,
      authorHandle: user.handle,
      authorAvatar: user.avatar,
      caption: caption.trim(),
      media: media ?? undefined,
      kind,
      audioTrack: kind === 'reel' ? 'Original Audio' : undefined,
    });
    setCaption('');
    setMedia(null);
    setError('');
    onPosted();
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title="New post">
      <div className="p-4">
        {/* author row */}
        <div className="mb-4 flex items-center gap-3">
          <Avatar name={user.name} src={user.avatar} size={40} />
          <div className="leading-tight">
            <div className="text-[15px] font-semibold text-text">{user.name}</div>
            <div className="text-[13px] text-text-2">{user.handle}</div>
          </div>
          <div className="ml-auto flex gap-1.5">
            {(['reel', 'post'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  kind === k ? 'bg-white text-black' : 'bg-surface-3 text-text-2'
                }`}
              >
                {k === 'reel' ? 'Reel' : 'Post'}
              </button>
            ))}
          </div>
        </div>

        {/* media preview / picker */}
        {media ? (
          <div className="relative mb-3 overflow-hidden rounded-xl bg-black">
            {media.kind === 'video' ? (
              <video src={media.dataUrl} controls className="max-h-72 w-full object-contain" />
            ) : (
              <img src={media.dataUrl} alt="preview" className="max-h-72 w-full object-contain" />
            )}
            <button
              onClick={() => setMedia(null)}
              className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white"
            >
              <X size={16} />
            </button>
            <div className="absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
              {media.kind === 'video' ? 'Video' : media.kind === 'gif' ? 'GIF' : 'Photo'}
            </div>
          </div>
        ) : (
          <button
            onClick={pickFile}
            disabled={busy}
            className="mb-3 flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-hairline bg-surface-2 py-10 text-text-2 transition hover:bg-surface-3 disabled:opacity-50"
          >
            {busy ? (
              <span className="text-sm">Processing…</span>
            ) : (
              <>
                <div className="flex gap-3 text-text-2">
                  <ImageIcon size={22} />
                  <Film size={22} />
                </div>
                <span className="text-sm">Tap to upload photo, video, or GIF</span>
                <span className="text-[11px] text-text-3">From your device gallery</span>
              </>
            )}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={onFile} />

        {/* caption */}
        <textarea
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder={kind === 'reel' ? 'Write a caption for your reel…' : "What's on your mind?"}
          rows={3}
          maxLength={500}
          className="w-full resize-none rounded-xl bg-surface-2 p-3 text-[15px] text-text outline-none placeholder:text-text-3 focus:bg-surface-3"
        />
        <div className="mt-1 flex items-center justify-between px-1">
          <span className="flex items-center gap-1 text-[12px] text-text-3"><Hash size={12} /> {caption.length}/500</span>
          {error && <span className="text-[12px] text-down">{error}</span>}
        </div>

        {/* post button */}
        <button
          onClick={submit}
          disabled={(!caption.trim() && !media) || busy}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-[15px] font-semibold text-black transition disabled:opacity-40"
        >
          <Send size={16} /> Publish
        </button>
      </div>
    </Sheet>
  );
}
