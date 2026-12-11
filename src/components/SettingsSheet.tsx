import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Ban,
  Bell,
  BellOff,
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
  MonitorSmartphone,
  Moon,
  Music,
  Pencil,
  Phone,
  QrCode,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sun,
  Trash2,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import {
  applyDocumentTheme,
  canAccessFounderDashboard,
  canModerateUsers,
  clearLoginActivity,
  DEFAULT_USER_SETTINGS,
  deleteOwnAccountAsync,
  disableUserPin,
  getAccessibleOfficialAccounts,
  getAccounts,
  getChats,
  getOriginalCallerAccount,
  getReturnOwnerId,
  getStoredThemeMode,
  isFounderUser,
  OFFICIAL_AVATAR,
  setUserPasscode,
  setUserPin,
  setupRecoveryCodes,
  switchToOfficialAccount,
  toggleBlockedUser,
  toggleMutedUser,
  updateUserSettings,
  verifyUserPin,
  type AuthUser,
  type ChatThread,
  type LoginActivityEntry,
  type Post,
  type UserSettings,
} from '@/store';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { buildSafeUserExport, evaluateSecurityScore, isWeakPin } from '@/utils/security';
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
  accounts?: AuthUser[];
  chats?: ChatThread[];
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

type PrivacyAudience = 'everyone' | 'followers' | 'nobody';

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
        <div className="text-xs font-medium text-text">{label}</div>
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
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

function AudienceSelector({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description?: string;
  value: PrivacyAudience;
  onChange: (next: PrivacyAudience) => void;
}) {
  return (
    <div className="space-y-2 py-2.5">
      <div>
        <div className="text-xs font-medium text-text">{label}</div>
        {description && <div className="text-[11px] leading-snug text-text-3">{description}</div>}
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
            onClick={() => onChange(opt.id)}
            className={`rounded-full py-1.5 text-[11px] font-semibold transition ${
              value === opt.id
                ? 'liquid-glass-light shadow-sm'
                : 'liquid-glass-pill text-text-3 hover:text-text'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function summarizeDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Navegador Web';
  const ua = navigator.userAgent || '';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Dispositivo';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'WebView';
  return `${os} · ${browser}`;
}

export function SettingsSheet({
  open,
  onClose,
  user,
  accounts,
  chats,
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
  const [tab, setTab] = useState<'basic' | 'defense' | 'advanced'>('basic');
  const [devicePerm, setDevicePerm] = useState<DevicePermissionState>(() =>
    getDeviceNotificationPermission()
  );

  // PIN states (supports 4 digits + optional 4-6 legacy)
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

  // Session manager states (Supabase)
  const [sessionInfo, setSessionInfo] = useState<{
    email: string;
    provider: string;
    lastSignInAt?: string;
    active: boolean;
  } | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [sessionMsg, setSessionMsg] = useState('');
  const [sessionError, setSessionError] = useState('');

  // Muted keywords input
  const [keywordDraft, setKeywordDraft] = useState('');

  // Account deletion states
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletePinCheck, setDeletePinCheck] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const settings: UserSettings = { ...DEFAULT_USER_SETTINGS, ...(user.settings ?? {}) };
  const activeTheme = settings.themeMode ?? getStoredThemeMode();
  const hasPinHash = Boolean(user.security?.pinHash);
  const hasPinActive = Boolean(
    hasPinHash && (settings.appLockEnabled || settings.protectChatCryptoWithPin)
  );
  const hasPasscode = Boolean(user.security?.passcodeHash);
  const remainingRecoveryCount = user.security?.recoveryCodesHashes?.length ?? 0;

  const isFounder = canAccessFounderDashboard(user);
  const canModerate = canModerateUsers(user);
  const canSelfDelete = !isFounderUser(user) && !user.isOfficial;
  const returnOwner = user.isOfficial ? getOriginalCallerAccount(user) : null;
  const canReturnOwner = Boolean(user.isOfficial && getReturnOwnerId() && onReturnPersonalOwner);
  const accessibleOfficials = getAccessibleOfficialAccounts(user);

  const securityEval = evaluateSecurityScore(user);

  const allAccounts = accounts ?? getAccounts();
  const allChats = chats ?? getChats();

  const blockedIds = Array.from(
    new Set([
      ...(settings.blockedUserIds ?? []),
      ...allChats
        .filter((c) => c.blocked && !c.isGroup && !c.isOfficial)
        .map((c) => c.peerId),
    ])
  ).filter((id) => id && id !== user.id);

  const mutedIds = Array.from(
    new Set([
      ...(settings.mutedUserIds ?? []),
      ...allChats
        .filter((c) => c.muted && !c.isGroup && !c.isOfficial)
        .map((c) => c.peerId),
    ])
  ).filter((id) => id && id !== user.id);

  useEffect(() => {
    if (!open) return;
    setSessionMsg('');
    setSessionError('');
    if (!supabase || !isSupabaseConfigured) {
      setSessionInfo({
        email: user.email || user.handle,
        provider: 'Sessão Local',
        active: true,
      });
      return;
    }
    let cancelled = false;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (cancelled) return;
        const sess = data.session;
        if (sess?.user) {
          const provider = String(
            sess.user.app_metadata?.provider ||
              sess.user.identities?.[0]?.provider ||
              'email'
          ).toUpperCase();
          setSessionInfo({
            email: sess.user.email || user.email || user.handle,
            provider,
            lastSignInAt: sess.user.last_sign_in_at,
            active: true,
          });
        } else {
          setSessionInfo({
            email: user.email || user.handle,
            provider: 'Local / Offline',
            active: false,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSessionInfo({
            email: user.email || user.handle,
            provider: 'Local',
            active: false,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, user.id, user.email, user.handle]);

  const patchSetting = <K extends keyof UserSettings>(key: K, value: UserSettings[K]) => {
    updateUserSettings(user.id, { [key]: value });
    onSettingsUpdated();
  };

  const handleSavePin = async (
    e: React.FormEvent,
    defaultScope?: 'chat_crypto' | 'app_lock'
  ) => {
    e.preventDefault();
    setPinError('');
    setPinMsg('');
    if (hasPinHash) {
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
    if (!/^\d{4}$/.test(pinDraft.trim())) {
      setPinError('Digite um PIN numérico exato de 4 dígitos.');
      return;
    }
    if (isWeakPin(pinDraft.trim())) {
      setPinError('Escolha um PIN mais forte (evite sequências como 1234 ou dígitos repetidos).');
      return;
    }
    const enableAppLock =
      defaultScope === 'app_lock'
        ? true
        : defaultScope === 'chat_crypto'
          ? settings.appLockEnabled
          : true;
    const protectChatCrypto =
      defaultScope === 'chat_crypto'
        ? true
        : defaultScope === 'app_lock'
          ? settings.protectChatCryptoWithPin
          : true;

    await setUserPin(user.id, pinDraft, {
      enableAppLock,
      protectChatCrypto,
    });
    setPinDraft('');
    setCurrentPinDraft('');
    setPinMsg('PIN de 4 dígitos protegido com PBKDF2-HMAC-SHA256.');
    onSettingsUpdated();
  };

  const handleDisablePin = async () => {
    setPinError('');
    setPinMsg('');
    if (hasPinHash) {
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

  const handleRevokeOtherSessions = async () => {
    if (revokingOthers) return;
    setSessionMsg('');
    setSessionError('');
    if (!supabase || !isSupabaseConfigured) {
      setSessionError('Sessões em nuvem indisponíveis no modo offline.');
      return;
    }
    setRevokingOthers(true);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) {
        setSessionError(error.message || 'Não foi possível encerrar outras sessões.');
      } else {
        setSessionMsg('Todas as outras sessões conectadas foram encerradas com segurança.');
      }
    } catch {
      setSessionError('Erro de conexão ao encerrar outras sessões.');
    } finally {
      setRevokingOthers(false);
    }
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
    if (hasPinHash) {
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
        setSessionMsg('');
        setSessionError('');
        onClose();
      }}
      title="Configurações & Defesa"
      maxHeight="90dvh"
    >
      <div className="space-y-4 p-4 pb-10">
        {/* Main Mode Switcher: Geral | Privacidade & Defesa | Avançados */}
        <div className="liquid-glass grid grid-cols-3 gap-1 rounded-full p-1">
          <button
            type="button"
            onClick={() => setTab('basic')}
            className={`flex items-center justify-center gap-1 rounded-full px-2 py-2 text-[11px] font-semibold transition ${
              tab === 'basic'
                ? 'liquid-glass-light shadow-sm'
                : 'text-text-3 hover:text-text'
            }`}
          >
            <AnimatedIcon
              icon={Sliders}
              size={13}
              className={tab === 'basic' ? 'text-current' : 'text-text-3'}
            />
            Geral
          </button>
          <button
            type="button"
            onClick={() => setTab('defense')}
            className={`flex items-center justify-center gap-1 rounded-full px-2 py-2 text-[11px] font-semibold transition ${
              tab === 'defense'
                ? 'liquid-glass-light shadow-sm'
                : 'text-text-3 hover:text-text'
            }`}
          >
            <AnimatedIcon
              icon={Shield}
              size={13}
              className={tab === 'defense' ? 'text-current' : 'text-text-3'}
            />
            Defesa
          </button>
          <button
            type="button"
            onClick={() => setTab('advanced')}
            className={`flex items-center justify-center gap-1 rounded-full px-2 py-2 text-[11px] font-semibold transition ${
              tab === 'advanced'
                ? 'liquid-glass-light shadow-sm'
                : 'text-text-3 hover:text-text'
            }`}
          >
            <AnimatedIcon
              icon={ShieldCheck}
              size={13}
              className={tab === 'advanced' ? 'text-current' : 'text-text-3'}
            />
            Conta ({securityEval.score}%)
          </button>
        </div>

        {tab === 'basic' ? (
          <div className="space-y-4">
            {/* Prominent Shortcut Card: Privacidade, Segurança e Defesa */}
            <button
              type="button"
              onClick={() => setTab('defense')}
              className="liquid-glass-accent flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left transition active:scale-[0.99]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/18 text-[#FFFFFF]">
                  <AnimatedIcon icon={ShieldCheck} size={18} className="text-[#FFFFFF]" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-[#FFFFFF]">
                    Privacidade, Segurança e Defesa
                  </div>
                  <div className="truncate text-[11px] text-white/85">
                    PIN Chat/Cripto · Status · Sessões · Anti-Phishing · Bloqueios
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-1 text-[10px] font-bold text-[#FFFFFF]">
                Abrir
              </span>
            </button>

            {/* Aparência & Tema do App (Modo Claro padrão / Modo Escuro opcional) */}
            <div className="space-y-2.5 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <AnimatedIcon
                    icon={activeTheme === 'dark' ? Moon : Sun}
                    size={14}
                    className="text-accent"
                  />
                  Aparência · Tema do App
                </span>
                <span className="text-[10px] font-semibold text-accent">
                  {activeTheme === 'dark' ? 'Modo Escuro' : 'Claro (Gelo)'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    patchSetting('themeMode', 'light');
                    applyDocumentTheme('light');
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition ${
                    activeTheme === 'light'
                      ? 'liquid-glass-light'
                      : 'liquid-glass-btn text-text-3 hover:text-text'
                  }`}
                >
                  <Sun size={14} strokeWidth={1.5} />
                  Claro (Padrão)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    patchSetting('themeMode', 'dark');
                    applyDocumentTheme('dark');
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition ${
                    activeTheme === 'dark'
                      ? 'liquid-glass-light'
                      : 'liquid-glass-btn text-text-3 hover:text-text'
                  }`}
                >
                  <Moon size={14} strokeWidth={1.5} />
                  Modo Escuro
                </button>
              </div>
            </div>

            {/* Quick Account Actions */}
            <div className="divide-y divide-hairline overflow-hidden rounded-2xl bg-surface-2 hairline">
              {canModerate && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOwnerPanel();
                  }}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-semibold text-text hover:bg-surface-3/45"
                >
                  <span className="flex items-center gap-2.5">
                    <AnimatedIcon icon={Shield} size={16} className="text-up" />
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
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-semibold text-up hover:bg-surface-3/45"
                >
                  <span className="flex items-center gap-2.5">
                    <AnimatedIcon icon={ArrowLeftRight} size={16} />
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
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-text hover:bg-surface-3/45"
                >
                  <span className="flex items-center gap-2.5">
                    <AnimatedIcon icon={ArrowLeftRight} size={16} className="text-accent" />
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
                className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-sm font-medium text-text hover:bg-surface-3/45"
              >
                <AnimatedIcon icon={Pencil} size={16} className="text-text-3" />
                Editar Perfil
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenConnections();
                }}
                className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-text hover:bg-surface-3/45"
              >
                <span className="flex items-center gap-2.5">
                  <AnimatedIcon icon={Link2} size={16} className="text-accent" />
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
                className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-text hover:bg-surface-3/45"
              >
                <span className="flex items-center gap-2.5">
                  <AnimatedIcon icon={QrCode} size={16} className="text-text-3" />
                  Compartilhar Perfil &amp; QR Code
                </span>
                <span className="text-xs text-text-3">{user.handle}</span>
              </button>

              <PWAInstallButton />
            </div>

            {/* Official SYNQ Accounts Switcher */}
            {accessibleOfficials.length > 0 && (
              <div className="space-y-2.5 rounded-2xl bg-surface-2 p-4 hairline">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text">Contas Oficiais SYNQ</span>
                  <span className="text-[10px] text-accent">
                    {isFounder ? 'Acesso Total (Fundador)' : 'Permissão Concedida'}
                  </span>
                </div>
                <div className="space-y-2">
                  {accessibleOfficials.map((off) => {
                    const active = user.id === off.id;
                    return (
                      <div
                        key={off.id}
                        className="flex items-center justify-between gap-2.5 rounded-xl bg-surface-1 px-3 py-2.5 hairline"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar name={off.name} src={off.avatar || OFFICIAL_AVATAR} size={34} ring />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-bold text-text">{off.name}</span>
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
                            active ? 'bg-up/15 text-up' : 'bg-cta text-cta-text'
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

            {/* Quick Privacy Toggle */}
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
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-text">
                <AnimatedIcon icon={Bell} variant="ring" size={13} className="text-accent" />
                Notificações
              </div>
              <div className="divide-y divide-hairline">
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
                      <div className="text-xs font-medium text-text">Notificações no dispositivo</div>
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
                        className="liquid-glass-btn shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold"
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
                        className="shrink-0 rounded-full bg-cta px-3 py-1 text-[11px] font-semibold text-cta-text"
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
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-text">
                <AnimatedIcon icon={Volume2} size={13} className="text-accent" />
                Mídia &amp; Reprodução
              </div>
              <div className="divide-y divide-hairline">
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
                  label="Reduzir animações (Modo Econômico)"
                  checked={settings.reducedMotion}
                  onChange={(v) => patchSetting('reducedMotion', v)}
                />
              </div>
            </div>

            {/* Support & Session */}
            <div className="divide-y divide-hairline overflow-hidden rounded-2xl bg-surface-2 hairline">
              {onOpenLegal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLegal();
                  }}
                  className="flex w-full items-center justify-between gap-2.5 px-4 py-3.5 text-left text-sm font-medium text-text hover:bg-surface-3/45"
                >
                  <span className="flex items-center gap-2.5">
                    <AnimatedIcon icon={ShieldCheck} size={16} className="text-accent" />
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
                className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-sm font-medium text-text hover:bg-surface-3/45"
              >
                <AnimatedIcon icon={Flag} size={16} className="text-text-3" />
                Denunciar Problema
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
                className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-sm font-medium text-down hover:bg-surface-3/45"
              >
                <AnimatedIcon icon={LogOut} size={16} />
                Sair da Conta
              </button>
            </div>
          </div>
        ) : tab === 'defense' ? (
          <div className="space-y-4">
            {/* 1. PRIVACIDADE GRANULAR (Telegram / VK) */}
            <div className="space-y-1 rounded-2xl bg-surface-2 px-4 py-3.5 hairline">
              <div className="mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-text">
                  <AnimatedIcon icon={UserCheck} size={14} className="text-accent" />
                  Privacidade Granular
                </span>
                <span className="text-[10px] font-medium text-text-3">Telegram · VK</span>
              </div>

              <div className="divide-y divide-hairline">
                <AudienceSelector
                  label="Quem vê meu status online / visto por último"
                  description="Controla exibição ao vivo no Chat e perfil"
                  value={settings.onlineStatusVisibility}
                  onChange={(val) => {
                    updateUserSettings(user.id, {
                      onlineStatusVisibility: val,
                      showActivityStatus: val !== 'nobody',
                    });
                    onSettingsUpdated();
                  }}
                />

                <AudienceSelector
                  label="Quem pode me enviar DMs ou iniciar ligações"
                  description="Aplica bloqueio preventivo em novas conversas e chamadas"
                  value={settings.allowDmsFrom}
                  onChange={(val) => patchSetting('allowDmsFrom', val)}
                />

                <AudienceSelector
                  label="Quem vê meu widget musical no perfil"
                  description="Controla música da bio e Spotify ao vivo para visitantes"
                  value={settings.musicVisibility}
                  onChange={(val) => patchSetting('musicVisibility', val)}
                />

                <ToggleRow
                  label="Remover metadados (EXIF / GPS) automaticamente"
                  description="Redesenha fotos no envio do Feed e Chat para apagar localização e modelo do celular"
                  checked={settings.stripExifOnUpload}
                  onChange={(v) => patchSetting('stripExifOnUpload', v)}
                />
              </div>
            </div>

            {/* 2. SEGURANÇA DA CONTA (Signal / Proton) */}
            <div className="space-y-3 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-text">
                  <AnimatedIcon icon={Lock} size={14} className="text-accent" />
                  Segurança da Conta &amp; PIN
                </span>
                <span className={`text-[11px] font-semibold ${hasPinActive ? 'text-up' : 'text-text-3'}`}>
                  {hasPinActive ? 'PIN 4 dígitos ativo' : 'Desativado'}
                </span>
              </div>

              <form onSubmit={(e) => void handleSavePin(e, 'chat_crypto')} className="space-y-2">
                {hasPinHash && (
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={currentPinDraft}
                    onChange={(e) => setCurrentPinDraft(e.target.value)}
                    placeholder="PIN atual (para alterar ou desativar)"
                    className="w-full rounded-xl bg-surface-1 px-3 py-2 text-xs text-text outline-none hairline placeholder:text-text-3"
                  />
                )}
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder={hasPinHash ? 'Novo PIN (4 dígitos)' : 'Criar PIN de 4 dígitos'}
                    className="flex-1 rounded-xl bg-surface-1 px-3 py-2 text-xs tracking-widest text-text outline-none hairline placeholder:tracking-normal placeholder:text-text-3"
                  />
                  <button
                    type="submit"
                    className="liquid-glass-accent shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#FFFFFF]"
                  >
                    {hasPinHash ? 'Alterar PIN' : 'Ativar PIN'}
                  </button>
                </div>
              </form>

              {hasPinHash && (
                <div className="divide-y divide-hairline pt-1">
                  <ToggleRow
                    label="Proteger abas Chat e Cripto com PIN"
                    description="Exige o PIN de 4 dígitos ao abrir mensagens ou carteira cripto"
                    checked={settings.protectChatCryptoWithPin}
                    onChange={(v) => patchSetting('protectChatCryptoWithPin', v)}
                  />
                  <ToggleRow
                    label="Bloqueio completo ao abrir o SYNQ"
                    description="Solicita o PIN antes de exibir qualquer tela do app"
                    checked={settings.appLockEnabled}
                    onChange={(v) => patchSetting('appLockEnabled', v)}
                  />
                </div>
              )}

              {hasPinHash && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLockNow();
                    }}
                    className="liquid-glass-btn flex-1 rounded-xl py-2 text-xs font-semibold"
                  >
                    Bloquear App Agora
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDisablePin()}
                    className="rounded-xl bg-down/15 px-3 py-2 text-xs font-semibold text-down hover:bg-down/25"
                  >
                    Desativar PIN
                  </button>
                </div>
              )}

              {pinError && <p className="text-[11px] text-down">{pinError}</p>}
              {pinMsg && <p className="text-[11px] text-up">{pinMsg}</p>}

              {/* Gerenciador de Sessões */}
              <div className="space-y-2.5 border-t border-hairline pt-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-text">
                    <AnimatedIcon icon={MonitorSmartphone} size={14} className="text-accent" />
                    Gerenciador de Sessões
                  </span>
                  <span className="rounded-full bg-up/15 px-2 py-0.5 text-[10px] font-semibold text-up">
                    Sessão Atual Ativa
                  </span>
                </div>

                <div className="rounded-xl bg-surface-1 p-3 text-[11px] hairline">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-text">
                      {summarizeDeviceLabel()}
                    </span>
                    <span className="shrink-0 text-[10px] font-semibold text-up">
                      {sessionInfo?.provider || 'AUTENTICADO'}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-text-3">
                    Conta: {sessionInfo?.email || user.email || user.handle}
                  </div>
                  {sessionInfo?.lastSignInAt && (
                    <div className="mt-0.5 text-[10px] text-text-3">
                      Último acesso: {new Date(sessionInfo.lastSignInAt).toLocaleString('pt-BR')}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={revokingOthers}
                  onClick={() => void handleRevokeOtherSessions()}
                  className="liquid-glass-btn flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold disabled:opacity-50"
                >
                  <AnimatedIcon
                    icon={RefreshCw}
                    variant="spin"
                    size={13}
                    className={revokingOthers ? 'animate-spin' : ''}
                  />
                  {revokingOthers ? 'Encerrando outras sessões…' : 'Encerrar outras sessões'}
                </button>

                {sessionMsg && <p className="text-[11px] text-up">{sessionMsg}</p>}
                {sessionError && <p className="text-[11px] text-down">{sessionError}</p>}
              </div>
            </div>

            {/* 3. DEFESA ATIVA E PROTEÇÃO DO USUÁRIO */}
            <div className="space-y-3 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-text">
                  <AnimatedIcon icon={ShieldAlert} size={14} className="text-accent" />
                  Defesa Ativa &amp; Contas Bloqueadas
                </span>
                <span className="text-[10px] font-medium text-up">Escudo Ativo</span>
              </div>

              <div className="divide-y divide-hairline">
                <ToggleRow
                  label="Escudo Anti-Phishing e Links Externos"
                  description="Detecta links encurtados ou suspeitos no Chat e exige confirmação antes de abrir"
                  checked={settings.confirmExternalLinks}
                  onChange={(v) => patchSetting('confirmExternalLinks', v)}
                />
                <ToggleRow
                  label="Cortina de privacidade em 2º plano"
                  description="Oculta a tela do SYNQ automaticamente ao trocar de aba ou minimizar o aplicativo"
                  checked={settings.privacyScreenBlur}
                  onChange={(v) => patchSetting('privacyScreenBlur', v)}
                />
              </div>

              {/* Usuários Bloqueados */}
              <div className="space-y-2 border-t border-hairline pt-2.5">
                <div className="flex items-center justify-between text-xs font-medium text-text">
                  <span className="flex items-center gap-1.5">
                    <AnimatedIcon icon={Ban} size={13} className="text-down" />
                    Usuários Bloqueados ({blockedIds.length})
                  </span>
                </div>
                {blockedIds.length === 0 ? (
                  <p className="text-[11px] text-text-3">Nenhum usuário bloqueado no momento.</p>
                ) : (
                  <div className="space-y-1.5">
                    {blockedIds.map((uid) => {
                      const acct = allAccounts.find((a) => a.id === uid);
                      const chat = allChats.find((c) => c.peerId === uid);
                      const label = acct?.name || chat?.peerName || 'Usuário';
                      const handle = acct?.handle || chat?.peerHandle || uid;
                      return (
                        <div
                          key={uid}
                          className="flex items-center justify-between gap-2 rounded-xl bg-surface-1 px-3 py-2 hairline"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Avatar name={label} src={acct?.avatar || chat?.peerAvatar} size={28} />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-text">{label}</div>
                              <div className="truncate text-[10px] text-text-3">{handle}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              toggleBlockedUser(user.id, uid);
                              onSettingsUpdated();
                            }}
                            className="liquid-glass-btn shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                          >
                            Desbloquear
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Usuários Silenciados */}
              <div className="space-y-2 border-t border-hairline pt-2.5">
                <div className="flex items-center justify-between text-xs font-medium text-text">
                  <span className="flex items-center gap-1.5">
                    <AnimatedIcon icon={BellOff} size={13} className="text-text-3" />
                    Conversas &amp; Usuários Silenciados ({mutedIds.length})
                  </span>
                </div>
                {mutedIds.length === 0 ? (
                  <p className="text-[11px] text-text-3">Nenhum contato silenciado no momento.</p>
                ) : (
                  <div className="space-y-1.5">
                    {mutedIds.map((uid) => {
                      const acct = allAccounts.find((a) => a.id === uid);
                      const chat = allChats.find((c) => c.peerId === uid);
                      const label = acct?.name || chat?.peerName || 'Usuário';
                      const handle = acct?.handle || chat?.peerHandle || uid;
                      return (
                        <div
                          key={uid}
                          className="flex items-center justify-between gap-2 rounded-xl bg-surface-1 px-3 py-2 hairline"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Avatar name={label} src={acct?.avatar || chat?.peerAvatar} size={28} />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-text">{label}</div>
                              <div className="truncate text-[10px] text-text-3">{handle}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              toggleMutedUser(user.id, uid);
                              onSettingsUpdated();
                            }}
                            className="liquid-glass-btn shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                          >
                            Reativar som
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Note highlighting Music & Call defense compatibility */}
              <div className="flex items-center gap-2 rounded-xl bg-surface-1 px-3 py-2 text-[11px] text-text-3 hairline">
                <AnimatedIcon icon={Phone} size={12} className="text-accent" />
                <span>Ligações e widget musical respeitam automaticamente suas regras acima.</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Security Score Overview */}
            <div className="space-y-3 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AnimatedIcon icon={ShieldCheck} size={16} className="text-up" />
                  <span className="text-xs font-bold text-text">Nível de Segurança</span>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    securityEval.score >= 80
                      ? 'bg-up/15 text-up'
                      : securityEval.score >= 45
                        ? 'bg-accent/15 text-accent'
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
                      c.passed ? 'text-text' : 'text-text-3'
                    }`}
                  >
                    <Check
                      size={12}
                      strokeWidth={1.5}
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
                <span className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <AnimatedIcon icon={Lock} size={14} className="text-accent" />
                  Bloqueio por PIN (SHA-256)
                </span>
                <span className={`text-[11px] font-medium ${hasPinActive ? 'text-up' : 'text-text-3'}`}>
                  {hasPinActive ? 'Ativo' : 'Desativado'}
                </span>
              </div>

              <form onSubmit={(e) => void handleSavePin(e, 'app_lock')} className="space-y-2">
                {hasPinHash && (
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={currentPinDraft}
                    onChange={(e) => setCurrentPinDraft(e.target.value)}
                    placeholder="PIN atual (para alterar ou desativar)"
                    className="w-full rounded-xl bg-surface-1 px-3 py-2 text-xs text-text outline-none hairline placeholder:text-text-3"
                  />
                )}
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder={hasPinHash ? 'Novo PIN (4 dígitos)' : 'Definir PIN (4 dígitos)'}
                    className="flex-1 rounded-xl bg-surface-1 px-3 py-2 text-xs text-text outline-none hairline placeholder:text-text-3"
                  />
                  <button
                    type="submit"
                    className="liquid-glass-light shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold"
                  >
                    {hasPinHash ? 'Alterar PIN' : 'Ativar PIN'}
                  </button>
                </div>
              </form>

              {hasPinHash && (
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
                              ? 'bg-cta text-cta-text'
                              : 'bg-surface-1 text-text-2 hairline'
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
                      className="liquid-glass-btn flex-1 rounded-xl py-2 text-xs font-semibold"
                    >
                      Bloquear App Agora
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisablePin()}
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
                <span className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <AnimatedIcon icon={KeyRound} size={14} className="text-accent" />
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
                  className="flex-1 rounded-xl bg-surface-1 px-3 py-2 text-xs text-text outline-none hairline placeholder:text-text-3"
                />
                <button
                  type="submit"
                  className="liquid-glass-light shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  Salvar
                </button>
                {hasPasscode && (
                  <button
                    type="button"
                    onClick={handleClearPasscode}
                    className="rounded-xl bg-surface-1 px-2.5 py-2 text-xs text-down hairline"
                  >
                    Remover
                  </button>
                )}
              </form>
              {passcodeMsg && <p className="text-[11px] text-up">{passcodeMsg}</p>}

              <div className="space-y-2 pt-2 hairline-t">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium text-text">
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
                    className="liquid-glass-light shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-semibold"
                  >
                    {remainingRecoveryCount > 0 ? 'Regerar' : 'Gerar 2FA'}
                  </button>
                </div>

                {recoveryCodes && (
                  <div className="space-y-2 rounded-xl bg-surface-1 p-3 hairline">
                    <div className="flex items-center justify-between text-[11px] text-up">
                      <span>Guarde em local seguro (exibido apenas agora)</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(recoveryCodes.join('\n'));
                          setCopiedCodes(true);
                        }}
                        className="flex items-center gap-1 text-text hover:text-accent"
                      >
                        {copiedCodes ? <Check size={12} strokeWidth={1.5} /> : <Copy size={12} strokeWidth={1.5} />}
                        {copiedCodes ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-text">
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

            {/* Anti-OSINT & Content Filtering */}
            <div className="space-y-3 rounded-2xl bg-surface-2 px-4 py-3 hairline">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <AnimatedIcon icon={EyeOff} size={13} className="text-accent" />
                  Anti-OSINT &amp; Filtros de Segurança
                </span>
                <span className="text-[10px] font-medium text-up">
                  {settings.stripExifOnUpload ? 'EXIF Ativo' : 'EXIF Pausado'}
                </span>
              </div>

              <div className="divide-y divide-hairline">
                <ToggleRow
                  label="Confirmação de leitura"
                  checked={settings.readReceipts}
                  onChange={(v) => patchSetting('readReceipts', v)}
                />
                <ToggleRow
                  label="Desfocar mídias desconhecidas"
                  description="Borra fotos/vídeos de contas que você não segue até tocar"
                  checked={settings.blurSensitiveMedia}
                  onChange={(v) => patchSetting('blurSensitiveMedia', v)}
                />
              </div>

              <div className="space-y-2 pt-2 hairline-t">
                <div className="text-xs font-medium text-text">
                  Palavras-chave silenciadas no Feed/Explore
                </div>
                <form onSubmit={handleAddKeyword} className="flex gap-2">
                  <input
                    value={keywordDraft}
                    onChange={(e) => setKeywordDraft(e.target.value)}
                    placeholder="Ex: spoiler, aposta, spam…"
                    className="flex-1 rounded-xl bg-surface-1 px-3 py-1.5 text-xs text-text outline-none hairline placeholder:text-text-3"
                  />
                  <button
                    type="submit"
                    className="liquid-glass-light rounded-xl px-3 py-1.5 text-xs font-semibold"
                  >
                    Bloquear
                  </button>
                </form>
                {settings.mutedKeywords.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {settings.mutedKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 rounded-full bg-surface-1 px-2.5 py-1 text-[11px] text-text hairline"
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
                          <X size={11} strokeWidth={1.5} />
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
                <span className="text-xs font-semibold text-text">
                  Logs &amp; Backup Local
                </span>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="liquid-glass-btn flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                >
                  <AnimatedIcon icon={Download} size={11} />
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
              <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                <AnimatedIcon icon={ShieldAlert} size={14} className="text-down" />
                Zona de Perigo
              </div>
              {canSelfDelete ? (
                !confirmDeleteOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-down/15 py-2.5 text-xs font-semibold text-down transition hover:bg-down/25"
                  >
                    <AnimatedIcon icon={Trash2} size={14} />
                    Apagar Minha Conta
                  </button>
                ) : (
                  <div className="space-y-2.5 rounded-xl border border-down/35 bg-surface-1 p-3">
                    <p className="text-xs leading-relaxed text-text-2">
                      Tem certeza? Isso apagará permanentemente sua conta ({user.handle}), posts,
                      momentos e destaques.
                    </p>
                    {hasPinHash && (
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={deletePinCheck}
                        onChange={(e) => setDeletePinCheck(e.target.value)}
                        placeholder="Confirme seu PIN atual"
                        className="w-full rounded-lg bg-surface-2 px-3 py-2 text-xs text-text outline-none hairline"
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
                        className="liquid-glass-btn min-h-[44px] flex-1 rounded-xl py-2 text-xs font-medium touch-manipulation disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={deleteBusy}
                        onClick={() => void handleDeleteOwnAccount()}
                        className="min-h-[44px] flex-1 rounded-xl bg-down py-2 text-xs font-bold text-[#FFFFFF] touch-manipulation disabled:opacity-50"
                      >
                        {deleteBusy ? 'Excluindo...' : 'Confirmar Exclusão'}
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <p className="flex items-center gap-1.5 text-[11px] text-up">
                  <ExternalLink size={12} strokeWidth={1.5} className="shrink-0" />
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
