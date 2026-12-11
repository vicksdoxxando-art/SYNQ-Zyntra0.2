import { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  KeyRound,
  Plus,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  getAccessibleOfficialAccounts,
  getDeviceKnownAccounts,
  getReturnOwnerId,
  OFFICIAL_AVATAR,
  returnFromOfficialAccount,
  switchToOfficialAccount,
  upsertSyncedAccount,
  type AuthUser,
} from '@/store';
import {
  cloudLogin,
  cloudSwitchDeviceAccount,
  getDeviceVaultAccounts,
  removeDeviceVaultAccount,
} from '@/services/cloudSync';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';

interface AccountSwitcherSheetProps {
  open: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  accounts: AuthUser[];
  onSwitchedAccount: (user: AuthUser) => void;
  onAddAccount: (prefillIdentifier?: string) => void;
}

export function AccountSwitcherSheet({
  open,
  onClose,
  currentUser,
  accounts,
  onSwitchedAccount,
  onAddAccount,
}: AccountSwitcherSheetProps) {
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [reauthTarget, setReauthTarget] = useState<{
    userId: string;
    handle: string;
    identifier: string;
  } | null>(null);
  const [reauthPassword, setReauthPassword] = useState('');
  const [, setVaultTick] = useState(0);

  const vaultEntries = getDeviceVaultAccounts();
  const knownLocal = getDeviceKnownAccounts();
  const accountById = new Map(accounts.map((a) => [a.id, a]));

  const savedProfilesMap = new Map<
    string,
    {
      userId: string;
      name: string;
      handle: string;
      email: string;
      avatar?: string;
      badgeTier: AuthUser['badgeTier'];
      verified?: boolean;
      hasToken: boolean;
    }
  >();

  for (const v of vaultEntries) {
    if (v.userId === currentUser.id) continue;
    const live = accountById.get(v.userId);
    savedProfilesMap.set(v.userId, {
      userId: v.userId,
      name: live?.name || v.name,
      handle: live?.handle || v.handle,
      email: live?.email || v.email,
      avatar: live?.avatar || v.avatar,
      badgeTier: live?.badgeTier ?? v.badgeTier ?? 'none',
      verified: live?.verified ?? v.verified,
      hasToken: Boolean(v.accessToken || v.refreshToken || v.expressToken),
    });
  }

  for (const local of knownLocal) {
    if (local.id === currentUser.id || local.isOfficial || savedProfilesMap.has(local.id)) continue;
    savedProfilesMap.set(local.id, {
      userId: local.id,
      name: local.name,
      handle: local.handle,
      email: local.email,
      avatar: local.avatar,
      badgeTier: local.badgeTier,
      verified: local.verified,
      hasToken: false,
    });
  }

  const otherSavedAccounts = Array.from(savedProfilesMap.values());
  const accessibleOfficials = getAccessibleOfficialAccounts(currentUser);
  const canReturnOwner = Boolean(currentUser.isOfficial && getReturnOwnerId());

  const handleSelectSavedAccount = async (item: {
    userId: string;
    handle: string;
    email: string;
    hasToken: boolean;
  }) => {
    if (switchingId) return;
    setError('');
    setReauthTarget(null);

    if (!item.hasToken) {
      setReauthTarget({
        userId: item.userId,
        handle: item.handle,
        identifier: item.email || item.handle,
      });
      setReauthPassword('');
      return;
    }

    setSwitchingId(item.userId);
    try {
      const res = await cloudSwitchDeviceAccount(item.userId);
      if (res.ok && res.user) {
        const synced = upsertSyncedAccount(res.user, { setAsCurrent: true });
        onSwitchedAccount(synced);
        onClose();
        return;
      }
      if (res.requiresReauth) {
        setReauthTarget({
          userId: item.userId,
          handle: item.handle,
          identifier: res.identifier || item.email || item.handle,
        });
        setReauthPassword('');
        setError(res.error || `Digite a senha de ${item.handle} para entrar.`);
        return;
      }
      setError(res.error || 'Não foi possível alternar para esta conta.');
    } finally {
      setSwitchingId(null);
    }
  };

  const handleInlineReauth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reauthTarget || !reauthPassword.trim() || switchingId) return;
    setError('');
    setSwitchingId(reauthTarget.userId);
    try {
      const nextUser = await cloudLogin({
        identifier: reauthTarget.identifier,
        password: reauthPassword.trim(),
      });
      const synced = upsertSyncedAccount(nextUser, { setAsCurrent: true });
      setReauthTarget(null);
      setReauthPassword('');
      onSwitchedAccount(synced);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Senha incorreta ou conta indisponível.');
    } finally {
      setSwitchingId(null);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        setError('');
        setReauthTarget(null);
        setReauthPassword('');
        onClose();
      }}
      title="Trocar de Perfil"
      maxHeight="88dvh"
      zIndexClass="z-[70]"
    >
      <div className="space-y-4 p-4 pb-8">
        {/* Active account card */}
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 p-3.5 hairline">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar
              name={currentUser.name}
              src={currentUser.avatar}
              size={44}
              ring={Boolean(currentUser.isOfficial)}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-bold text-text">{currentUser.name}</span>
                <VerifiedBadge
                  tier={currentUser.badgeTier}
                  verified={currentUser.verified}
                  isOfficial={currentUser.isOfficial}
                  size={15}
                  holderHandle={currentUser.handle}
                />
              </div>
              <div className="truncate text-xs text-text-3">{currentUser.handle}</div>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 rounded-full bg-up/15 px-3 py-1 text-[11px] font-semibold text-up whitespace-nowrap shrink-0">
            <Check size={12} />
            Ativa
          </span>
        </div>

        {error && (
          <div className="rounded-xl bg-down/15 px-3.5 py-2.5 text-xs font-medium text-down">
            {error}
          </div>
        )}

        {/* Inline password confirmation when a saved profile token expired */}
        {reauthTarget && (
          <form onSubmit={handleInlineReauth} className="space-y-2.5 rounded-2xl bg-surface-2 p-3.5 hairline">
            <div className="flex items-center gap-2 text-xs font-semibold text-text">
              <KeyRound size={14} strokeWidth={1.5} className="text-up" />
              Confirmar senha para {reauthTarget.handle}
            </div>
            <input
              type="password"
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
              placeholder={`Senha de ${reauthTarget.handle}`}
              autoFocus
              className="min-h-[44px] w-full rounded-xl bg-surface-1 px-3 py-2 text-sm text-text outline-none placeholder:text-text-3 hairline"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setReauthTarget(null);
                  setReauthPassword('');
                }}
                className="min-h-[44px] flex-1 rounded-xl bg-surface-2 text-xs font-semibold text-text-2 touch-manipulation"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!reauthPassword.trim() || switchingId !== null}
                className="liquid-glass-light min-h-[44px] flex-1 rounded-xl text-xs font-bold touch-manipulation disabled:opacity-45"
              >
                {switchingId === reauthTarget.userId ? 'Entrando…' : 'Entrar nesta conta'}
              </button>
            </div>
          </form>
        )}

        {/* Saved accounts on this device */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-text-2">Contas salvas neste dispositivo</div>

          {otherSavedAccounts.length === 0 ? (
            <p className="rounded-2xl bg-surface-2 px-4 py-4 text-center text-xs text-text-3 hairline">
              Nenhuma outra conta salva neste dispositivo ainda. Entre em outra conta abaixo para alternar com um toque.
            </p>
          ) : (
            <div className="space-y-2">
              {otherSavedAccounts.map((item) => (
                <div
                  key={item.userId}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 p-2.5 hairline"
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-disabled={switchingId !== null}
                    onClick={() => {
                      if (switchingId === null) void handleSelectSavedAccount(item);
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && switchingId === null) {
                        e.preventDefault();
                        void handleSelectSavedAccount(item);
                      }
                    }}
                    className={`flex min-h-[46px] min-w-0 flex-1 items-center gap-3 text-left touch-manipulation ${
                      switchingId !== null ? 'cursor-wait opacity-70' : 'cursor-pointer'
                    }`}
                  >
                    <Avatar name={item.name} src={item.avatar} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-text">{item.name}</span>
                        <VerifiedBadge
                          tier={item.badgeTier}
                          verified={item.verified}
                          size={14}
                          holderHandle={item.handle}
                        />
                      </div>
                      <div className="truncate text-xs text-text-3">
                        {item.handle}
                        {switchingId === item.userId ? ' · Alternando…' : ''}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label={`Remover ${item.handle} deste dispositivo`}
                    onClick={() => {
                      removeDeviceVaultAccount(item.userId);
                      setVaultTick((n) => n + 1);
                    }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-3 touch-manipulation hover:bg-surface-3 hover:text-down"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Official accounts switcher (for Founder / authorized team members) */}
        {(canReturnOwner || accessibleOfficials.length > 0) && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-text-2">
              <Shield size={13} className="text-up" />
              Contas Oficiais SYNQ
            </div>

            {canReturnOwner && (
              <button
                type="button"
                onClick={() => {
                  const owner = returnFromOfficialAccount();
                  if (owner) {
                    onSwitchedAccount(owner);
                    onClose();
                  }
                }}
                className="flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-up/15 px-3.5 py-2.5 text-left text-xs font-semibold text-up touch-manipulation hover:bg-up/25"
              >
                <span className="flex items-center gap-2">
                  <ArrowLeftRight size={15} />
                  Voltar para minha conta pessoal
                </span>
              </button>
            )}

            {accessibleOfficials.map((off) => {
              const isActive = off.id === currentUser.id;
              if (isActive) return null;
              return (
                <div
                  key={off.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    const switched = switchToOfficialAccount(currentUser.id, off.id);
                    if (switched) {
                      onSwitchedAccount(switched);
                      onClose();
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      const switched = switchToOfficialAccount(currentUser.id, off.id);
                      if (switched) {
                        onSwitchedAccount(switched);
                        onClose();
                      }
                    }
                  }}
                  className="flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 rounded-2xl bg-surface-2 px-3 py-2 text-left hairline touch-manipulation hover:bg-surface-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={off.name} src={off.avatar || OFFICIAL_AVATAR} size={36} ring />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-text">{off.name}</span>
                        <VerifiedBadge tier="platinum" isOfficial size={13} holderHandle={off.handle} />
                      </div>
                      <div className="truncate text-[11px] text-text-3">{off.handle}</div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-up whitespace-nowrap">Alternar</span>
                </div>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onClose();
            onAddAccount();
          }}
          className="liquid-glass-light flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold touch-manipulation transition"
        >
          <Plus size={16} strokeWidth={1.5} />
          Entrar ou criar outra conta
        </button>
      </div>
    </Sheet>
  );
}
