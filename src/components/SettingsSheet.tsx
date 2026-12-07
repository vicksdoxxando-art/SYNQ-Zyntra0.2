import { useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Check,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  Flag,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Pencil,
  QrCode,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import {
  canAccessFounderDashboard,
  canModerateUsers,
  clearLoginActivity,
  DEFAULT_USER_SETTINGS,
  deleteOwnAccountAsync,
  disableUserPin,
  getAccessibleOfficialAccounts,
  getOriginalCallerAccount,
  getReturnOwnerId,
  isFounderUser,
  OFFICIAL_AVATAR,
  setUserPasscode,
  setUserPin,
  setupRecoveryCodes,
  switchToOfficialAccount,
  updateUserSettings,
  verifyUserPin,
  type AuthUser,
  type LoginActivityEntry,
  type Post,
  type UserSettings,
} from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { buildSafeUserExport, evaluateSecurityScore } from '@/utils/security';
import { timeAgo } from '@/utils/format';
import {
  getDeviceNotificationPermission,
  isDeviceNotificationSupported,
  playNotificationChime,
  requestDeviceNotificationPermission,
  showDeviceNotification,
  type DevicePermissionState,
} from '@/utils/deviceNotifications';
import type { ReportTarget } from '@/components/ReportModal';

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  posts: Post[];
  loginActivity: LoginActivityEntry[];
  connectedCount: number;
  onEditProfile: () => void;
  onOpenOwnerPanel: () => void;
  onOpenConnections: () => void;
  onOpenQrShare: () => void;
  onOpenAccountSwitcher?: () => void;
  onReturnPersonalOwner?: () => void;
  onSwitchedAccount?: (user: AuthUser) => void;
  onReport: (target: ReportTarget) => void;
  onSettingsUpdated: () => void;
  onLockNow: () => void;
  onLogout: () => void;
  onOpenLegal?: () => void;
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-white">{label}</div>
        {description && <div className="text-[11px] leading-snug text-text-3">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${
          checked ? 'bg-up' : 'bg-surface-3'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsSheet({
  open,
  onClose,
  user,
  posts,
  loginActivity,
  connectedCount,
  onEditProfile,
  onOpenOwnerPanel,
  onOpenConnections,
  onOpenQrShare,
  onOpenAccountSwitcher,
  onReturnPersonalOwner,
  onSwitchedAccount,
  onReport,
  onSettingsUpdated,
  onLockNow,
  onLogout,
  onOpenLegal,
}: SettingsSheetProps) {
  const [tab, setTab] = useState<'basic' | 'advanced'>('basic');
  const [devicePerm, setDevicePerm] = useState<DevicePermissionState>(() =>
    getDeviceNotificationPermission()
  );

  // PIN states
  const [pinDraft, setPinDraft] = useState('');
  const [currentPinDraft, setCurrentPinDraft] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [pinError, setPinError] = useState('');

  // Account passcode states
  const [passcodeDraft, setPasscodeDraft] = useState('');
  const [passcodeMsg, setPasscodeMsg] = useState('');

  // 2FA recovery codes states
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Muted keywords input
  const [keywordDraft, setKeywordDraft] = useState('');

  // Account deletion states
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletePinCheck, setDeletePinCheck] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const settings: UserSettings = { ...DEFAULT_USER_SETTINGS, ...(user.settings ?? {}) };
  const hasPin = Boolean(user.security?.pinHash && settings.appLockEnabled);
  const hasPasscode = Boolean(user.security?.passcodeHash);
  const remainingRecoveryCount = user.security?.recoveryCodesHashes?.length ?? 0;

  const isFounder = canAccessFounderDashboard(user);
  const canModerate = canModerateUsers(user);
  const canSelfDelete = !isFounderUser(user) && !user.isOfficial;
  const returnOwner = user.isOfficial ? getOriginalCallerAccount(user) : null;
  const canReturnOwner = Boolean(user.isOfficial && getReturnOwnerId() && onReturnPersonalOwner);
  const accessibleOfficials = getAccessibleOfficialAccounts(user);

  const securityEval = evaluateSecurityScore(user);

  const patchSetting = <K extends keyof UserSettings>(key: K, value: UserSettings[K]) => {
    updateUserSettings(user.id, { [key]: value });
    onSettingsUpdated();
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinMsg('');
    if (hasPin) {
      const check = await verifyUserPin(user.id, currentPinDraft);
      if (!check.ok) {
        setPinError(
          check.remainingSec
            ? `Bloqueado por ${check.remainingSec}s após tentativas incorretas.`
            : 'PIN atual incorreto.'
        );
        return;
      }
    }
    if (!/^\d{4,6}$/.test(pinDraft.trim())) {
      setPinError('Digite um PIN numérico de 4 a 6 dígitos.');
      return;
    }
    await setUserPin(user.id, pinDraft);
    setPinDraft('');
    setCurrentPinDraft('');
    setPinMsg('PIN de bloqueio salvo com SHA-256.');
    onSettingsUpdated();
  };

  const handleDisablePin = async () => {
    setPinError('');
    setPinMsg('');
    if (hasPin) {
      const check = await verifyUserPin(user.id, currentPinDraft);
      if (!check.ok) {
        setPinError(
          check.remainingSec
            ? `Aguarde ${check.remainingSec}s para tentar novamente.`
            : 'Informe o PIN atual para desativar.'
        );
        return;
      }
    }
    disableUserPin(user.id);
    setPinDraft('');
    setCurrentPinDraft('');
    setPinMsg('Bloqueio por PIN desativado.');
    onSettingsUpdated();
  };

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasscodeMsg('');
    if (passcodeDraft.trim().length < 4) {
      setPasscodeMsg('Use pelo menos 4 caracteres.');
      return;
    }
    await setUserPasscode(user.id, passcodeDraft);
    setPasscodeDraft('');
    setPasscodeMsg('Senha da conta atualizada (SHA-256).');
    onSettingsUpdated();
  };

  const handleClearPasscode = async () => {
    await setUserPasscode(user.id, '');
    setPasscodeDraft('');
    setPasscodeMsg('Senha de login removida.');
    onSettingsUpdated();
  };

  const handleGenerate2fa = async () => {
    const codes = await setupRecoveryCodes(user.id);
    setRecoveryCodes(codes);
    setCopiedCodes(false);
    onSettingsUpdated();
  };

  const handleAddKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = keywordDraft.trim().toLowerCase();
    if (!clean) return;
    if (!settings.mutedKeywords.includes(clean)) {
      patchSetting('mutedKeywords', [...settings.mutedKeywords, clean]);
    }
    setKeywordDraft('');
  };

  const handleExportJson = () => {
    const payload = buildSafeUserExport(user, posts);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `synq-dados-${user.handle.replace('@', '')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteOwnAccount = async () => {
    if (deleteBusy) return;
    setDeleteError('');
    if (hasPin) {
      const check = await verifyUserPin(user.id, deletePinCheck);
      if (!check.ok) {
        setDeleteError(
          check.remainingSec
            ? `Aguarde ${check.remainingSec}s.`
            : 'PIN incorreto para confirmar exclusão.'
        );
        return;
      }
    }
    setDeleteBusy(true);
    try {
      const res = await deleteOwnAccountAsync(user.id);
      if (!res.ok) {
        setDeleteError(res.error || 'Não foi possível excluir sua conta na nuvem.');
        return;
      }
      setConfirmDeleteOpen(false);
      setDeletePinCheck('');
      onClose();
      onLogout();
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        setConfirmDeleteOpen(false);
        setRecoveryCodes(null);
        setPinError('');
        setPinMsg('');
        setPasscodeMsg('');
        onClose();
      }}
      title="Configurações & Segurança"
      maxHeight="90dvh"
    >
      <div className="space-y-4 p-4 pb-10">
        {/* Main Mode Switcher: Básicos vs Avançados */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 hairline">
          <button
            type="button"
            onClick={() => setTab('basic')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'basic' ? 'bg-white text-black' : 'text-text-2 hover:text-white'
            }`}
          >
            <Sliders size={13} />
            Básicos
          </button>
          <button
            type="button"
            onClick={() => setTab('advanced')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'advanced' ? 'bg-white text-black' : 'text-text-2 hover:text-white'
            }`}
          >
            <ShieldCheck size={13} />
            Avançados ({securityEval.score}%)
          </button>
        </div>

        {tab === 'basic' ? (
          <div className="space-y-4">
            {/* Quick Account Actions */}
            <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl bg-surface-2 hairline">
              {canModerate && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOwnerPanel();
                  }}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-semibold text-white hover:bg-white/5"
                >
                  <span className="flex items-center gap-2.5">
                    <Shield size={16} className="text-up" />
                    {isFounder ? 'Painel do Fundador & Moderação' : 'Painel de Moderação'}
                  </span>
                  <span className="text-xs text-up">{isFounder ? 'Fundador' : 'Moderador'}</span>
                </button>
              )}

              {canReturnOwner && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReturnPersonalOwner?.();
                  }}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-semibold text-up hover:bg-white/5"
                >
                  <span className="flex items-center gap-2.5">
                    <ArrowLeftRight size={16} />
                    Voltar para {returnOwner?.handle || 'Conta Pessoal'}
                  </span>
                </button>
              )}

              {onOpenAccountSwitcher && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAccountSwitcher();
                  }}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-white hover:bg-white/5"
                >
                  <span className="flex items-center gap-2.5">
                    <ArrowLeftRight size={16} className="text-up" />
                    Trocar de Perfil / Contas
                  </span>
                  <span className="text-xs text-text-3">{user.handle}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditProfile();
                }}
                className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-sm font-medium text-white hover:bg-white/5"
              >
                <Pencil size={16} className="text-text-2" />
                Editar Perfil
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenConnections();
                }}
                className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-white hover:bg-white/5"
              >
                <span className="flex items-center gap-2.5">
                  <Link2 size={16} className="text-up" />
                  Conexões (Spotify, Games)
                </span>
                <span className="text-xs text-text-3">{connectedCount} conectadas</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenQrShare();
                }}
                className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-white hover:bg-white/5"
              >
                <span className="flex items-center gap-2.5">
                  <QrCode size={16} className="text-text-2" />
                  Compartilhar Perfil &amp; QR Code
                </span>
                <span className="text-xs text-text-3">{user.handle}</span>
              </button>

              <PWAInstallButton />
            </div>

            {/* Official SYNQ Accounts Switcher (Founder or Explicitly Permitted Users Only) */}
            {accessibleOfficials.length > 0 && (
              <div className="space-y-2.5 rounded-2xl bg-surface-2 p-4 hairline">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Contas Oficiais SYNQ</span>
                  <span className="text-[10px] text-up">
                    {isFounder ? 'Acesso Total (Fundador)' : 'Permissão Concedida'}
                  </span>
                </div>
                <div className="space-y-2">
                  {accessibleOfficials.map((off) => {
                    const active = user.id === off.id;
                    return (
                      <div
                        key={off.id}
                        className="flex items-center justify-between gap-2.5 rounded-xl bg-[#0B0B0D] px-3 py-2.5 hairline"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar name={off.name} src={off.avatar || OFFICIAL_AVATAR} size={34} ring />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-bold text-white">{off.name}</span>
                              <VerifiedBadge
                                tier="platinum"
                                isOfficial
                                size={13}
                                holderHandle={off.handle}
                              />
                            </div>
                            <div className="truncate text-[11px] text-text-3">{off.handle}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (active) {
                              onClose();
                              onReturnPersonalOwner?.();
                              return;
                            }
                            const switched = switchToOfficialAccount(user.id, off.id);
                            if (switched) {
                              onClose();
                              onSwitchedAccount?.(switched);
                            }
                          }}
                          className={`rounded-full px-3 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            active ? 'bg-up/15 text-up' : 'bg-white text-black'
                          }`}
                        >
                          {active ? 'Voltar' : 'Entrar'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Privacy Toggle in Basic Tab */}
            <div className="rounded-2xl bg-surface-2 px-4 py-2 hairline">
              <ToggleRow
                label="Perfil Privado"
                description="Apenas seguidores veem suas fotos, takes e momentos"
                checked={settings.privateAccount}
                onChange={(v) => patchSetting('privateAccount', v)}
              />
            </div>

            {/* Basic Preferences: Notifications */}
            <div className="rounded-2xl bg-surface-2 px-4 py-3 hairline">
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-white">
                <Bell size={13} className="text-up" />
                Notificações
              </div>
              <div className="divide-y divide-white/[0.06]">
                <ToggleRow
                  label="Alertas no aplicativo"
                  description="Seguidores, comentários, mensagens e ligações"
                  checked={settings.pushNotifications}
                  onChange={(v) => {
                    patchSetting('pushNotifications', v);
                    if (v && getDeviceNotificationPermission() === 'default') {
                      void requestDeviceNotificationPermission().then(setDevicePerm);
                    }
                  }}
                />
                {isDeviceNotificationSupported() && (
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white">Notificações no dispositivo</div>
                      <div className="text-[11px] leading-snug text-text-3">
                        {devicePerm === 'granted'
                          ? 'Ativadas para mensagens e ligações neste aparelho'
                          : devicePerm === 'denied'
                            ? 'Bloqueadas nas permissões do navegador/aparelho'
                            : 'Permita alertas no celular ou computador'}
                      </div>
                    </div>
                    {devicePerm === 'granted' ? (
                      <button
                        type="button"
                        onClick={() => {
                          playNotificationChime();
                          void showDeviceNotification({
                            title: 'SYNQ',
                            body: 'As notificações e toques estão ativos neste dispositivo.',
                            tag: 'synq-test',
                          });
                        }}
                        className="shrink-0 rounded-full bg-surface-3 px-3 py-1 text-[11px] font-semibold text-white hover:bg-white/15"
                      >
                        Testar alerta
                      </button>
                    ) : devicePerm === 'default' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await requestDeviceNotificationPermission();
                          setDevicePerm(next);
                          if (next === 'granted') {
                            playNotificationChime();
                          }
                        }}
                        className="shrink-0 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-black"
                      >
                        Ativar
                      </button>
                    ) : (
                      <span className="shrink-0 text-[11px] font-medium text-down">Bloqueado</span>
                    )}
                  </div>
                )}
                <ToggleRow
                  label="Sons de interface e toque"
                  checked={settings.soundEffects}
                  onChange={(v) => patchSetting('soundEffects', v)}
                />
                <ToggleRow
                  label="Prévia de mensagens"
                  description="Mostrar texto da mensagem nas notificações"
                  checked={settings.messagePreviews}
                  onChange={(v) => patchSetting('messagePreviews', v)}
                />
              </div>
            </div>

            {/* Basic Preferences: Media & Playback */}
            <div className="rounded-2xl bg-surface-2 px-4 py-3 hairline">
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-white">
                <Volume2 size={13} className="text-up" />
                Mídia &amp; Reprodução
              </div>
              <div className="divide-y divide-white/[0.06]">
                <ToggleRow
                  label="Autoplay em Takes"
                  description="Reproduzir vídeos automaticamente ao rolar"
                  checked={settings.autoPlayReels}
                  onChange={(v) => patchSetting('autoPlayReels', v)}
                />
                <ToggleRow
                  label="Iniciar vídeos sem som"
                  checked={settings.startVideosMuted}
                  onChange={(v) => patchSetting('startVideosMuted', v)}
                />
                <ToggleRow
                  label="Auto-tocar música nas Notas"
                  description="Reproduzir música automaticamente ao abrir uma Nota"
                  checked={settings.autoPlayNotesMusic}
                  onChange={(v) => patchSetting('autoPlayNotesMusic', v)}
                />
                <ToggleRow
                  label="Economia de dados"
                  description="Comprimir imagens enviadas para usar menos dados"
                  checked={settings.dataSaverMode}
                  onChange={(v) => patchSetting('dataSaverMode', v)}
                />
                <ToggleRow
                  label="Reduzir animações (Modo OLED)"
                  checked={settings.reducedMotion}
                  onChange={(v) => patchSetting('reducedMotion', v)}
                />
              </div>
            </div>

            {/* Support & Session */}
            <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl bg-surface-2 hairline">
              {onOpenLegal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLegal();
                  }}
                  className="flex w-full items-center justify-between gap-2.5 px-4 py-3.5 text-left text-sm font-medium text-white hover:bg-white/5"
                >
                  <span className="flex items-center gap-2.5">
                    <ShieldCheck size={16} className="text-up" />
                    Privacidade, Termos &amp; Cookies
                  </span>
                  <span className="text-[10px] font-semibold text-text-3">GESTOR OF · M2 DIGITAN</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onReport({
                    targetType: 'profile',
                    targetId: user.id,
                    targetUserId: user.id,
                    targetHandle: user.handle,
                    contentPreview: user.bio || user.name,
                  });
                }}
                className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-sm font-medium text-white hover:bg-white/5"
              >
                <Flag size={16} className="text-text-2" />
                Denunciar Problema
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
                className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-sm font-medium text-down hover:bg-white/5"
              >
                <LogOut size={16} />
                Sair da Conta
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Security Score Overview */}
            <div className="space-y-3 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={16} className="text-up" />
                  <span className="text-xs font-bold text-white">Nível de Segurança</span>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    securityEval.score >= 80
                      ? 'bg-up/15 text-up'
                      : securityEval.score >= 45
                        ? 'bg-white/15 text-white'
                        : 'bg-down/15 text-down'
                  }`}
                >
                  {securityEval.level} · {securityEval.score}%
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-3">
                <div
                  className="h-full rounded-full bg-up transition-all"
                  style={{ width: `${securityEval.score}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                {securityEval.checks.map((c) => (
                  <div
                    key={c.id}
                    className={`flex items-center gap-1.5 text-[11px] ${
                      c.passed ? 'text-white' : 'text-text-3'
                    }`}
                  >
                    <Check
                      size={12}
                      className={c.passed ? 'shrink-0 text-up' : 'shrink-0 text-text-3/40'}
                    />
                    <span className="truncate">{c.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* App Lock PIN (SHA-256) */}
            <div className="space-y-3 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Lock size={14} className="text-up" />
                  Bloqueio do App por PIN (SHA-256)
                </span>
                <span className={`text-[11px] font-medium ${hasPin ? 'text-up' : 'text-text-3'}`}>
                  {hasPin ? 'Ativo' : 'Desativado'}
                </span>
              </div>

              <form onSubmit={handleSavePin} className="space-y-2">
                {hasPin && (
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={currentPinDraft}
                    onChange={(e) => setCurrentPinDraft(e.target.value)}
                    placeholder="PIN atual (para alterar ou desativar)"
                    className="w-full rounded-xl bg-surface-3 px-3 py-2 text-xs text-white outline-none placeholder:text-text-3"
                  />
                )}
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value)}
                    placeholder={hasPin ? 'Novo PIN (4–6 dígitos)' : 'Definir PIN (4–6 dígitos)'}
                    className="flex-1 rounded-xl bg-surface-3 px-3 py-2 text-xs text-white outline-none placeholder:text-text-3"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-black shrink-0"
                  >
                    {hasPin ? 'Alterar PIN' : 'Ativar PIN'}
                  </button>
                </div>
              </form>

              {hasPin && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-text-2">
                    <span>Bloqueio automático</span>
                    <div className="flex gap-1">
                      {(
                        [
                          { val: 0, label: 'Ao abrir' },
                          { val: 60, label: '1 min' },
                          { val: 300, label: '5 min' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() => patchSetting('appLockTimeoutSec', opt.val)}
                          className={`rounded-lg px-2 py-1 text-[10px] font-medium ${
                            settings.appLockTimeoutSec === opt.val
                              ? 'bg-white text-black'
                              : 'bg-surface-3 text-text-2'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onLockNow();
                      }}
                      className="flex-1 rounded-xl bg-surface-3 py-2 text-xs font-semibold text-white hover:bg-white/10"
                    >
                      Bloquear App Agora
                    </button>
                    <button
                      type="button"
                      onClick={handleDisablePin}
                      className="rounded-xl bg-down/15 px-3 py-2 text-xs font-semibold text-down hover:bg-down/25"
                    >
                      Desativar
                    </button>
                  </div>
                </div>
              )}

              {pinError && <p className="text-[11px] text-down">{pinError}</p>}
              {pinMsg && <p className="text-[11px] text-up">{pinMsg}</p>}
            </div>

            {/* Account Passcode + 2FA Recovery Codes */}
            <div className="space-y-3 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <KeyRound size={14} className="text-up" />
                  Senha de Login &amp; 2FA
                </span>
                <span
                  className={`text-[11px] font-medium ${hasPasscode ? 'text-up' : 'text-text-3'}`}
                >
                  {hasPasscode ? 'Senha ativa' : 'Sem senha'}
                </span>
              </div>

              <form onSubmit={handleSavePasscode} className="flex gap-2">
                <input
                  type="password"
                  value={passcodeDraft}
                  onChange={(e) => setPasscodeDraft(e.target.value)}
                  placeholder={hasPasscode ? 'Nova senha de login…' : 'Criar senha de login…'}
                  className="flex-1 rounded-xl bg-surface-3 px-3 py-2 text-xs text-white outline-none placeholder:text-text-3"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-black shrink-0"
                >
                  Salvar
                </button>
                {hasPasscode && (
                  <button
                    type="button"
                    onClick={handleClearPasscode}
                    className="rounded-xl bg-surface-3 px-2.5 py-2 text-xs text-down"
                  >
                    Remover
                  </button>
                )}
              </form>
              {passcodeMsg && <p className="text-[11px] text-up">{passcodeMsg}</p>}

              <div className="space-y-2 pt-2 hairline-t">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium text-white">
                      Códigos de Recuperação 2FA
                    </div>
                    <div className="text-[11px] text-text-3">
                      {remainingRecoveryCount > 0
                        ? `${remainingRecoveryCount} códigos de uso único disponíveis`
                        : 'Gere códigos de backup para desbloqueio seguro'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerate2fa}
                    className="rounded-xl bg-white px-3 py-1.5 text-[11px] font-semibold text-black shrink-0"
                  >
                    {remainingRecoveryCount > 0 ? 'Regerar' : 'Gerar 2FA'}
                  </button>
                </div>

                {recoveryCodes && (
                  <div className="space-y-2 rounded-xl bg-[#0B0B0D] p-3 hairline">
                    <div className="flex items-center justify-between text-[11px] text-up">
                      <span>Guarde em local seguro (exibido apenas agora)</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(recoveryCodes.join('\n'));
                          setCopiedCodes(true);
                        }}
                        className="flex items-center gap-1 text-white hover:text-up"
                      >
                        {copiedCodes ? <Check size={12} /> : <Copy size={12} />}
                        {copiedCodes ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-white">
                      {recoveryCodes.map((c) => (
                        <div key={c} className="rounded bg-surface-2 px-2 py-1 text-center">
                          {c}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Advanced Privacy Controls */}
            <div className="space-y-2 rounded-2xl bg-surface-2 px-4 py-3 hairline">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <UserCheck size={13} className="text-up" />
                Privacidade &amp; Controle Social
              </div>
              <div className="divide-y divide-white/[0.06]">
                <ToggleRow
                  label="Conta Privada"
                  description="Apenas seguidores veem suas publicações no Explore e perfil"
                  checked={settings.privateAccount}
                  onChange={(v) => patchSetting('privateAccount', v)}
                />
                <ToggleRow
                  label="Mostrar atividade ao vivo"
                  description="Exibir Spotify e jogos atuais no Chat e Perfil"
                  checked={settings.showActivityStatus}
                  onChange={(v) => patchSetting('showActivityStatus', v)}
                />
                <ToggleRow
                  label="Confirmação de leitura"
                  checked={settings.readReceipts}
                  onChange={(v) => patchSetting('readReceipts', v)}
                />
                <ToggleRow
                  label="Confirmar links externos"
                  description="Exibir aviso de domínio antes de abrir links da bio"
                  checked={settings.confirmExternalLinks}
                  onChange={(v) => patchSetting('confirmExternalLinks', v)}
                />
              </div>

              <div className="pt-2 hairline-t">
                <div className="mb-1.5 text-xs font-medium text-white">
                  Quem pode enviar mensagens (DMs)
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'everyone', label: 'Todos' },
                      { id: 'followers', label: 'Seguidores' },
                      { id: 'nobody', label: 'Ninguém' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patchSetting('allowDmsFrom', opt.id)}
                      className={`rounded-xl py-1.5 text-xs font-semibold transition ${
                        settings.allowDmsFrom === opt.id
                          ? 'bg-white text-black'
                          : 'bg-surface-3 text-text-2 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Anti-OSINT & Content Filtering */}
            <div className="space-y-3 rounded-2xl bg-surface-2 px-4 py-3 hairline">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <EyeOff size={13} className="text-up" />
                  Anti-OSINT &amp; Filtros de Segurança
                </span>
                <span className="text-[10px] font-medium text-up">
                  {settings.stripExifOnUpload ? 'EXIF Ativo' : 'EXIF Pausado'}
                </span>
              </div>

              <div className="divide-y divide-white/[0.06]">
                <ToggleRow
                  label="Remover metadados EXIF / GPS"
                  description="Redesenha fotos no envio para apagar localização e modelo do aparelho"
                  checked={settings.stripExifOnUpload}
                  onChange={(v) => patchSetting('stripExifOnUpload', v)}
                />
                <ToggleRow
                  label="Desfocar mídias desconhecidas"
                  description="Borra fotos/vídeos de contas que você não segue até tocar"
                  checked={settings.blurSensitiveMedia}
                  onChange={(v) => patchSetting('blurSensitiveMedia', v)}
                />
              </div>

              <div className="space-y-2 pt-2 hairline-t">
                <div className="text-xs font-medium text-white">
                  Palavras-chave silenciadas no Feed/Explore
                </div>
                <form onSubmit={handleAddKeyword} className="flex gap-2">
                  <input
                    value={keywordDraft}
                    onChange={(e) => setKeywordDraft(e.target.value)}
                    placeholder="Ex: spoiler, aposta, spam…"
                    className="flex-1 rounded-xl bg-surface-3 px-3 py-1.5 text-xs text-white outline-none placeholder:text-text-3"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-black"
                  >
                    Bloquear
                  </button>
                </form>
                {settings.mutedKeywords.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {settings.mutedKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 rounded-full bg-surface-3 px-2.5 py-1 text-[11px] text-white"
                      >
                        {kw}
                        <button
                          type="button"
                          onClick={() =>
                            patchSetting(
                              'mutedKeywords',
                              settings.mutedKeywords.filter((k) => k !== kw)
                            )
                          }
                          aria-label={`Remover ${kw}`}
                          className="text-text-3 hover:text-down"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Session Audit & Data Export */}
            <div className="space-y-3 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  Sessões, Logs &amp; Backup
                </span>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex items-center gap-1 rounded-lg bg-surface-3 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/10"
                >
                  <Download size={11} />
                  Exportar JSON
                </button>
              </div>

              <div className="pt-1 hairline-t">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-text-2">Atividade de Login</span>
                  {loginActivity.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        clearLoginActivity();
                        onSettingsUpdated();
                      }}
                      className="text-[11px] text-text-3 hover:text-down"
                    >
                      Limpar logs
                    </button>
                  )}
                </div>
                {loginActivity.length === 0 ? (
                  <p className="text-xs text-text-3">Nenhuma sessão registrada.</p>
                ) : (
                  <div className="space-y-1.5">
                    {loginActivity.slice(0, 6).map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 text-[11px] text-text-2"
                      >
                        <span className="truncate">
                          {entry.handle} · {entry.method} · {entry.device}
                        </span>
                        <span className="shrink-0 text-text-3">{timeAgo(entry.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Danger Zone: Delete Account */}
            <div className="space-y-2.5 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <ShieldAlert size={14} className="text-down" />
                Zona de Perigo
              </div>
              {canSelfDelete ? (
                !confirmDeleteOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-down/15 py-2.5 text-xs font-semibold text-down transition hover:bg-down/25"
                  >
                    <Trash2 size={14} />
                    Apagar Minha Conta
                  </button>
                ) : (
                  <div className="space-y-2.5 rounded-xl border border-down/35 bg-[#0B0B0D] p-3">
                    <p className="text-xs leading-relaxed text-text-2">
                      Tem certeza? Isso apagará permanentemente sua conta ({user.handle}), posts,
                      momentos e destaques.
                    </p>
                    {hasPin && (
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={deletePinCheck}
                        onChange={(e) => setDeletePinCheck(e.target.value)}
                        placeholder="Confirme seu PIN atual"
                        className="w-full rounded-lg bg-surface-2 px-3 py-2 text-xs text-white outline-none hairline"
                      />
                    )}
                    {deleteError && <p className="text-xs font-medium text-down">{deleteError}</p>}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={deleteBusy}
                        onClick={() => {
                          setConfirmDeleteOpen(false);
                          setDeletePinCheck('');
                          setDeleteError('');
                        }}
                        className="min-h-[44px] flex-1 rounded-xl bg-surface-3 py-2 text-xs font-medium text-white touch-manipulation disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={deleteBusy}
                        onClick={() => void handleDeleteOwnAccount()}
                        className="min-h-[44px] flex-1 rounded-xl bg-down py-2 text-xs font-bold text-white touch-manipulation disabled:opacity-50"
                      >
                        {deleteBusy ? 'Excluindo...' : 'Confirmar Exclusão'}
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <p className="flex items-center gap-1.5 text-[11px] text-up">
                  <ExternalLink size={12} className="shrink-0" />
                  Proteção Indestrutível Fundador / Oficial ativa — conta protegida contra exclusão.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
