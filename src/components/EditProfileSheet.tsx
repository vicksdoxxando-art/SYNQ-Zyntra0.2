import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Link2, Lock, Music, Plus, Smile, Trash2, X } from 'lucide-react';
import {
  DEFAULT_USER_SETTINGS,
  prepareFile,
  updateUser,
  type AuthUser,
  type MusicTrack,
  type ProfileBadge,
} from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { MusicPickerSheet } from '@/components/MusicPickerSheet';
import { sanitizeExternalUrl } from '@/utils/format';
import { sanitizeRenderText, sanitizeSingleLineInput, sanitizeTextInput } from '@/utils/sanitize';

interface EditProfileSheetProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onSaved: (user: AuthUser) => void;
}

export function EditProfileSheet({ open, onClose, user, onSaved }: EditProfileSheetProps) {
  const [name, setName] = useState(user.name);
  const [handle, setHandle] = useState(user.handle);
  const [bio, setBio] = useState(user.bio);
  const [statusEmoji, setStatusEmoji] = useState(user.statusBubble.emoji);
  const [statusText, setStatusText] = useState(user.statusBubble.text);
  const [link, setLink] = useState(user.link);
  const [bioSong, setBioSong] = useState<MusicTrack | undefined>(user.bioSong);
  const [avatar, setAvatar] = useState(user.avatar);
  const [banner, setBanner] = useState(user.banner);
  const [badges, setBadges] = useState<ProfileBadge[]>(user.badges);
  const [privateAccount, setPrivateAccount] = useState(Boolean(user.settings?.privateAccount));
  const [badgeLabel, setBadgeLabel] = useState('');
  const [linkError, setLinkError] = useState('');
  const [bannerError, setBannerError] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);

  const avatarRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const badgeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setName(user.name);
      setHandle(user.handle);
      setBio(user.bio);
      setStatusEmoji(user.statusBubble.emoji);
      setStatusText(user.statusBubble.text);
      setLink(user.link);
      setBioSong(user.bioSong);
      setAvatar(user.avatar);
      setBanner(user.banner);
      setBadges(user.badges);
      setPrivateAccount(Boolean(user.settings?.privateAccount));
      setLinkError('');
      setBannerError('');
      setAvatarBusy(false);
      setBannerBusy(false);
    }
  }, [open, user]);

  const pickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBannerError('');
    setAvatarBusy(true);
    try {
      const prepared = await prepareFile(file);
      setAvatar(prepared.dataUrl);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Não foi possível processar a foto de perfil.');
    } finally {
      setAvatarBusy(false);
      if (avatarRef.current) avatarRef.current.value = '';
    }
  };

  const pickBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBannerError('');
    setBannerBusy(true);
    try {
      const prepared = await prepareFile(file, { maxWidth: 1200, quality: 0.78 });
      setBanner(prepared.dataUrl);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Não foi possível carregar o banner.');
    } finally {
      setBannerBusy(false);
      if (bannerRef.current) bannerRef.current.value = '';
    }
  };

  const pickBadgeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const prepared = await prepareFile(file);
    const cleanCustomLabel = sanitizeSingleLineInput(badgeLabel, 24);
    const label = cleanCustomLabel || sanitizeSingleLineInput(file.name.replace(/\.[^.]+$/, ''), 16) || 'Badge';
    setBadges((prev) => [
      ...prev,
      {
        id: `badge-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        label,
        dataUrl: prepared.dataUrl,
      },
    ]);
    setBadgeLabel('');
    if (badgeRef.current) badgeRef.current.value = '';
  };

  const removeBadge = (id: string) => {
    setBadges((prev) => prev.filter((b) => b.id !== id));
  };

  const save = () => {
    const trimmedLink = link.trim();
    let safeLink = '';
    if (trimmedLink) {
      const sanitized = sanitizeExternalUrl(trimmedLink);
      if (!sanitized) {
        setLinkError('Informe um link válido começando com https://.');
        return;
      }
      safeLink = sanitized;
    }

    const cleanHandleRaw = sanitizeSingleLineInput(handle, 40).replace(/\s+/g, '');
    const normalizedHandle = user.isOfficial
      ? user.handle
      : cleanHandleRaw.startsWith('@')
        ? cleanHandleRaw
        : `@${cleanHandleRaw || 'user'}`;

    const next = updateUser(user.id, {
      name: sanitizeSingleLineInput(name, 60) || user.name,
      handle: normalizedHandle,
      bio: sanitizeTextInput(bio, 320),
      statusBubble: {
        emoji: sanitizeSingleLineInput(statusEmoji, 12) || '🌑',
        text: sanitizeSingleLineInput(statusText, 80),
      },
      link: safeLink,
      bioSong,
      avatar,
      banner: banner || '',
      badges,
      settings: {
        ...DEFAULT_USER_SETTINGS,
        ...(user.settings ?? {}),
        privateAccount,
      },
    });
    if (!next) {
      setBannerError('Não foi possível salvar suas alterações no momento. Tente usar uma capa menor.');
      return;
    }
    onSaved(next);
    onClose();
  };

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Editar perfil" maxHeight="90dvh">
        <div className="space-y-5 p-4 pb-8">
          <div className="relative mb-10">
            <div className="relative h-28 overflow-hidden rounded-xl bg-surface-2 hairline">
              {banner && (
                <img src={banner} alt="Capa" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
              )}
              <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
                {banner && (
                  <button
                    type="button"
                    disabled={bannerBusy}
                    onClick={() => {
                      setBanner('');
                      setBannerError('');
                      if (bannerRef.current) bannerRef.current.value = '';
                    }}
                    className="flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1.5 text-xs font-medium text-red-400 backdrop-blur-sm hover:bg-black/85 disabled:opacity-50"
                  >
                    <Trash2 size={12} />
                    Remover
                  </button>
                )}
                <button
                  type="button"
                  disabled={bannerBusy}
                  onClick={() => bannerRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm hover:bg-black/85 disabled:opacity-50"
                >
                  <Camera size={13} />
                  {bannerBusy ? 'Enviando...' : 'Capa'}
                </button>
              </div>
            </div>

            <div className="absolute -bottom-8 left-4 z-20">
              <div className="relative">
                <Avatar name={name || user.name} src={avatar} size={68} ring />
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => avatarRef.current?.click()}
                  aria-label="Alterar foto de perfil"
                  className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-cta text-cta-text shadow-md disabled:opacity-50"
                >
                  <Camera size={13} strokeWidth={1.5} />
                </button>
              </div>
            </div>

            <input
              ref={bannerRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={pickBanner}
            />
            <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={pickAvatar} />
          </div>
          {bannerError && <p className="-mt-2 text-xs text-down">{bannerError}</p>}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-2">Nome</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                className="w-full rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm text-text outline-none focus:bg-surface-3"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-2">@Usuário</label>
              <input
                value={handle}
                disabled={Boolean(user.isOfficial)}
                onChange={(e) => setHandle(e.target.value)}
                maxLength={28}
                className="w-full rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm text-text outline-none focus:bg-surface-3 disabled:opacity-50"
              />
            </div>
          </div>

          <div className="rounded-xl bg-surface-2 p-3 hairline">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-text-2">
              <Smile size={14} />
              Balão de Status
            </div>
            <div className="flex gap-2">
              <input
                value={statusEmoji}
                onChange={(e) => setStatusEmoji(e.target.value)}
                placeholder="🌑"
                maxLength={4}
                className="w-14 rounded-lg bg-surface-3 px-2 py-2 text-center text-sm text-text outline-none"
              />
              <input
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="Compartilhe um pensamento rápido…"
                maxLength={48}
                className="flex-1 rounded-lg bg-surface-3 px-3 py-2 text-sm text-text outline-none placeholder:text-text-3"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-2">Bio</label>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={3}
              maxLength={180}
              className="w-full resize-none rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm text-text outline-none focus:bg-surface-3"
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-text-2">
              <Link2 size={13} />
              Link Seguro (Site)
            </label>
            <input
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setLinkError('');
              }}
              placeholder="https://seusite.com"
              className="w-full rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm text-text outline-none placeholder:text-text-3 focus:bg-surface-3"
            />
            {linkError && <p className="mt-1 text-xs text-down">{linkError}</p>}
          </div>

          {/* Instagram-Style Real Music Picker for Bio Song */}
          <div className="rounded-xl bg-surface-2 p-3 hairline">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-medium text-text-2">
                <Music size={14} strokeWidth={1.5} />
                Música da Bio
              </span>
              {bioSong && (
                <button
                  type="button"
                  onClick={() => setBioSong(undefined)}
                  className="flex items-center gap-1 text-[11px] text-text-3 hover:text-down"
                >
                  <X size={12} /> Remover
                </button>
              )}
            </div>

            {bioSong ? (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-3 p-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <img
                    src={bioSong.cover}
                    alt={bioSong.title}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-text">{bioSong.title}</div>
                    <div className="truncate text-[11px] text-text-2">
                      {bioSong.artist} · trecho {bioSong.durationSec}s
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMusicPickerOpen(true)}
                  className="liquid-glass-light rounded-lg px-2.5 py-1.5 text-[11px] font-semibold shrink-0"
                >
                  Trocar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setMusicPickerOpen(true)}
                className="liquid-glass-btn flex w-full items-center justify-center gap-2 rounded-xl py-3 text-xs font-semibold"
              >
                <Music size={14} strokeWidth={1.5} />
                Pesquisar músicas (15s–30s)
              </button>
            )}
          </div>

          {/* Custom PNG / GIF Badges */}
          <div className="rounded-xl bg-surface-2 p-3 hairline">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-text-2">Emblemas Personalizados (PNG / GIF)</span>
              <span className="text-[11px] text-text-3">{badges.length} ativo(s)</span>
            </div>

            {badges.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {badges.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center gap-2 rounded-lg bg-surface-3 px-2.5 py-1.5 hairline"
                  >
                    <img src={b.dataUrl} alt={sanitizeRenderText(b.label)} className="h-5 w-5 rounded-sm object-contain" />
                    <span className="text-xs text-text">{sanitizeRenderText(b.label)}</span>
                    <button
                      type="button"
                      onClick={() => removeBadge(b.id)}
                      aria-label={`Remover ${b.label}`}
                      className="text-text-3 hover:text-down"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <input
                value={badgeLabel}
                onChange={(e) => setBadgeLabel(e.target.value)}
                placeholder="Nome do emblema"
                maxLength={18}
                className="flex-1 rounded-lg bg-surface-3 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3"
              />
              <button
                type="button"
                onClick={() => badgeRef.current?.click()}
                className="liquid-glass-light flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Plus size={14} strokeWidth={1.5} />
                Enviar PNG/GIF
              </button>
              <input
                ref={badgeRef}
                type="file"
                accept="image/png,image/gif,image/webp,image/svg+xml"
                className="hidden"
                onChange={pickBadgeFile}
              />
            </div>
          </div>

          {/* Private Profile Switch */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 p-3.5 hairline">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                <Lock size={13} strokeWidth={1.5} className="text-up" />
                Perfil Privado
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-text-3">
                Apenas seus seguidores podem ver suas publicações, takes e momentos.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={privateAccount}
              onClick={() => setPrivateAccount((prev) => !prev)}
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                privateAccount ? 'bg-up' : 'bg-surface-3'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                  privateAccount ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <button
            type="button"
            disabled={avatarBusy || bannerBusy}
            onClick={save}
            className="liquid-glass-light flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold transition active:scale-[0.99] disabled:opacity-50"
          >
            <Check size={16} strokeWidth={1.5} />
            {avatarBusy || bannerBusy ? 'Processando mídia...' : 'Salvar Alterações'}
          </button>
        </div>
      </Sheet>

      <MusicPickerSheet
        open={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setBioSong(track)}
        title="Selecionar música da bio"
      />
    </>
  );
}
