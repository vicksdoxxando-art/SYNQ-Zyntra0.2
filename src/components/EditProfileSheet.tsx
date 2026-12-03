import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Link2, Lock, Music2, Plus, Smile, Trash2, X } from 'lucide-react';
import {
  DEFAULT_USER_SETTINGS,
  isAnimatedMediaDataUrl,
  isGhostUser,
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

  const isGhost = isGhostUser(user);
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
    const lowerName = file.name.toLowerCase();
    const isAnimatedFile =
      file.type === 'image/gif' ||
      lowerName.endsWith('.gif') ||
      file.type.startsWith('video/');
    if (isGhost && isAnimatedFile) {
      setBannerError(
        'Banner animado (GIF) é exclusivo para contas cadastradas. Crie uma conta gratuita para usar.'
      );
      if (bannerRef.current) bannerRef.current.value = '';
      return;
    }
    setBannerBusy(true);
    try {
      const prepared = await prepareFile(file, isGhost ? { stripExif: true } : undefined);
      if (isGhost && isAnimatedMediaDataUrl(prepared.dataUrl)) {
        setBannerError(
          'Banner animado (GIF) é exclusivo para contas cadastradas. Crie uma conta gratuita para usar.'
        );
        return;
      }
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
    const label = badgeLabel.trim() || file.name.replace(/\.[^.]+$/, '').slice(0, 16) || 'Badge';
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

    const normalizedHandle = user.isOfficial
      ? user.handle
      : handle.trim().startsWith('@')
        ? handle.trim()
        : `@${handle.trim() || 'user'}`;

    const next = updateUser(user.id, {
      name: name.trim() || user.name,
      handle: normalizedHandle,
      bio: bio.trim(),
      statusBubble: {
        emoji: statusEmoji.trim() || '🌑',
        text: statusText.trim(),
      },
      link: safeLink,
      bioSong: isGhost ? undefined : bioSong,
      avatar,
      banner: isGhost && isAnimatedMediaDataUrl(banner) ? user.banner : banner,
      badges,
      settings: {
        ...DEFAULT_USER_SETTINGS,
        ...(user.settings ?? {}),
        privateAccount,
      },
    });
    if (next) onSaved(next);
    onClose();
  };

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Editar perfil" maxHeight="90vh">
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
                    className="flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1.5 text-xs font-medium text-down backdrop-blur-sm hover:bg-black/85 disabled:opacity-50"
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
                  className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-white text-black shadow-md disabled:opacity-50"
                >
                  <Camera size={13} />
                </button>
              </div>
            </div>

            <input
              ref={bannerRef}
              type="file"
              accept={isGhost ? 'image/jpeg,image/png,image/webp' : 'image/*'}
              className="hidden"
              onChange={pickBanner}
            />
            <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={pickAvatar} />
          </div>
          {isGhost && (
            <p className="-mt-2 text-[11px] text-text-3">
              Ghost ID: apenas capa estática (banner animado GIF exige conta cadastrada).
            </p>
          )}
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
                <Music2 size={14} />
                Música da Bio
              </span>
              {!isGhost && bioSong && (
                <button
                  type="button"
                  onClick={() => setBioSong(undefined)}
                  className="flex items-center gap-1 text-[11px] text-text-3 hover:text-down"
                >
                  <X size={12} /> Remover
                </button>
              )}
            </div>

            {isGhost ? (
              <div className="flex items-center gap-2.5 rounded-xl bg-surface-3 px-3 py-3 text-xs text-text-3">
                <Lock size={14} className="shrink-0 text-text-3" />
                <span>Música na Bio indisponível no Ghost ID. Crie uma conta gratuita para usar.</span>
              </div>
            ) : bioSong ? (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-3 p-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <img
                    src={bioSong.cover}
                    alt={bioSong.title}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-white">{bioSong.title}</div>
                    <div className="truncate text-[11px] text-text-2">
                      {bioSong.artist} · trecho {bioSong.durationSec}s
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMusicPickerOpen(true)}
                  className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-black shrink-0"
                >
                  Trocar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setMusicPickerOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-surface-3 py-3 text-xs font-semibold text-white hover:bg-white/10"
              >
                <Music2 size={14} />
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
                    <img src={b.dataUrl} alt={b.label} className="h-5 w-5 rounded-sm object-contain" />
                    <span className="text-xs text-text">{b.label}</span>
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
                className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black whitespace-nowrap shrink-0"
              >
                <Plus size={14} />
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
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Lock size={13} className="text-up" />
                Perfil Privado
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-text-3">
                Apenas seus seguidores podem ver suas publicações, reels e stories.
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
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-sm font-semibold text-black transition active:scale-[0.99] disabled:opacity-50"
          >
            <Check size={16} />
            {avatarBusy || bannerBusy ? 'Processando mídia...' : 'Salvar Alterações'}
          </button>
        </div>
      </Sheet>

      <MusicPickerSheet
        open={musicPickerOpen && !isGhost}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setBioSong(track)}
        title="Selecionar música da bio"
      />
    </>
  );
}
