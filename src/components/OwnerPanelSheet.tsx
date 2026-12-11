import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Flag,
  Plus,
  Shield,
  ShieldAlert,
  SquarePen,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  banAccountPermanently,
  banSentinelaActors,
  canAccessFounderDashboard,
  canModerateTarget,
  canModerateUsers,
  createAccountFromAdmin,
  createOfficialAccount,
  deleteAccountPermanently,
  getBrandName,
  getReturnOwnerId,
  grantOfficialAccess,
  isFounderUser,
  OFFICIAL_AVATAR,
  OFFICIAL_CHANNEL_ID,
  OFFICIAL_HANDLE,
  resolveReportAction,
  returnFromOfficialAccount,
  revokeOfficialAccess,
  setAccountSuspended,
  setBrandName,
  setUserBadgeTier,
  setUserRole,
  switchToOfficialAccount,
  updateCommunityRequestStatus,
  warnAccount,
  type AuthUser,
  type CommunityRequest,
  type ReportEntry,
  type SentinelaAlert,
  type VerificationTier,
} from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { timeAgo } from '@/utils/format';

interface OwnerPanelSheetProps {
  open: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  accounts: AuthUser[];
  reports: ReportEntry[];
  requests: CommunityRequest[];
  sentinelaAlerts: SentinelaAlert[];
  onRefresh: () => void;
  onSwitchedAccount: (user: AuthUser) => void;
}

export function OwnerPanelSheet({
  open,
  onClose,
  currentUser,
  accounts,
  reports,
  requests,
  sentinelaAlerts,
  onRefresh,
  onSwitchedAccount,
}: OwnerPanelSheetProps) {
  const [tab, setTab] = useState<'accounts' | 'official' | 'sentinela' | 'reports' | 'requests'>('accounts');
  const [brandInput, setBrandInput] = useState(() => getBrandName());
  const [brandSaved, setBrandSaved] = useState(false);
  const [newName, setNewName] = useState('');
  const [newHandle, setNewHandle] = useState('');
  const [newOfficialName, setNewOfficialName] = useState('');
  const [newOfficialSlug, setNewOfficialSlug] = useState('');
  const [newOfficialBio, setNewOfficialBio] = useState('');
  const [officialError, setOfficialError] = useState('');
  const [grantPickByOfficial, setGrantPickByOfficial] = useState<Record<string, string>>({});
  const [exportedAlertId, setExportedAlertId] = useState<string | null>(null);
  const [adminNotice, setAdminNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [modDraft, setModDraft] = useState<{
    targetId: string;
    mode: 'warn' | 'suspend' | 'ban' | 'delete';
    reason: string;
  } | null>(null);
  const modDraftRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!modDraft) return;
    const t = window.setTimeout(() => {
      modDraftRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [modDraft?.targetId, modDraft?.mode]);

  // Founder or Active Moderator Lock
  if (!canModerateUsers(currentUser)) return null;

  const isFounder = canAccessFounderDashboard(currentUser);
  const brand = getBrandName();
  const openReportsCount = reports.filter((r) => r.status === 'open').length;
  const activeSentinelaCount = sentinelaAlerts.filter((a) => a.status === 'active_freeze').length;
  const officialAccounts = accounts.filter((a) => a.isOfficial);
  const thirdPartyAccounts = accounts.filter((a) => !a.isOfficial);
  const delegatableUsers = thirdPartyAccounts.filter((a) => !isFounderUser(a) && !a.suspended);
  const returnOwnerId = getReturnOwnerId();

  const saveBrand = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = setBrandName(brandInput);
    setBrandInput(updated);
    setBrandSaved(true);
    onRefresh();
    window.setTimeout(() => setBrandSaved(false), 1600);
  };

  const createAcct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newHandle.trim()) return;
    createAccountFromAdmin(currentUser.id, {
      name: newName.trim(),
      handle: newHandle.trim(),
    });
    setNewName('');
    setNewHandle('');
    onRefresh();
  };

  const handleSwitchOfficial = (officialId: string = OFFICIAL_CHANNEL_ID) => {
    if (currentUser.isOfficial && currentUser.id === officialId && returnOwnerId) {
      const personal = returnFromOfficialAccount();
      if (personal) {
        onSwitchedAccount(personal);
        onRefresh();
        onClose();
      }
      return;
    }
    const official = switchToOfficialAccount(currentUser.id, officialId);
    if (official) {
      onSwitchedAccount(official);
      onRefresh();
      onClose();
    }
  };

  const handleReturnToFounder = () => {
    const personal = returnFromOfficialAccount();
    if (personal) {
      onSwitchedAccount(personal);
      onRefresh();
      onClose();
    }
  };

  const handleCreateOfficial = (e: React.FormEvent) => {
    e.preventDefault();
    setOfficialError('');
    if (!newOfficialName.trim() || !newOfficialSlug.trim()) return;
    const created = createOfficialAccount(currentUser.id, {
      name: newOfficialName,
      handle: newOfficialSlug,
      bio: newOfficialBio,
    });
    if (!created) {
      setOfficialError('Handle inválido ou já existente.');
      return;
    }
    setNewOfficialName('');
    setNewOfficialSlug('');
    setNewOfficialBio('');
    onRefresh();
  };

  const exportDossier = (alert: SentinelaAlert) => {
    const dossier = {
      platform: getBrandName(),
      system: 'IA Sentinela Forensic Monitor',
      alertId: alert.id,
      classificationCode: alert.code,
      capturedAtUtc: alert.timestamp,
      status: alert.status,
      room: {
        id: alert.roomId,
        title: alert.roomTitle,
      },
      offendingLinkOrPayload: alert.offendingLink,
      detectedTrigger: alert.detectedTrigger,
      reason: alert.reason,
      roomOwner: alert.roomOwner,
      offendingUploader: alert.uploader,
      connectedParticipants: alert.participants,
    };

    const jsonText = JSON.stringify(dossier, null, 2);
    try {
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `IA_SENTINELA_DOSSIER_${alert.id}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      // Fallback copy
      if (navigator.clipboard) {
        void navigator.clipboard.writeText(jsonText);
      }
    }
    setExportedAlertId(alert.id);
    window.setTimeout(() => setExportedAlertId(null), 2000);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isFounder ? 'Painel do Fundador & Moderação' : 'Painel de Moderação'}
      maxHeight="90dvh"
    >
      <div className="space-y-4 p-4 pb-10">
        {adminNotice && (
          <div
            role="status"
            className={`sticky top-2 z-20 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-md hairline ${
              adminNotice.isError ? 'bg-down/20 text-down' : 'bg-surface-1/95 text-up'
            }`}
          >
            {adminNotice.isError ? (
              <AlertTriangle size={14} className="shrink-0" />
            ) : (
              <Check size={14} className="shrink-0" />
            )}
            <span>{adminNotice.text}</span>
          </div>
        )}
        {/* Customizable Brand Name Control (Founder Only) */}
        {isFounder && (
          <form onSubmit={saveBrand} className="space-y-2 rounded-2xl bg-surface-2 p-3.5 hairline">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-text">Nome da Marca</span>
              <span className="text-[11px] text-text-3">Acesso exclusivo do Fundador</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={brandInput}
                onChange={(e) => setBrandInput(e.target.value)}
                maxLength={24}
                placeholder="SYNQ"
                className="flex-1 rounded-xl bg-surface-3 px-3 py-2 text-xs font-semibold text-text outline-none placeholder:text-text-3"
              />
              <button
                type="submit"
                className="liquid-glass-light flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {brandSaved ? <Check size={13} /> : null}
                {brandSaved ? 'Salvo' : 'Salvar Marca'}
              </button>
            </div>
          </form>
        )}

        {/* One-click Official Brand Account Switcher (Founder Only) */}
        {isFounder && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 p-3.5 hairline">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar
                name={currentUser.isOfficial ? currentUser.name : `${brand} Oficial`}
                src={OFFICIAL_AVATAR}
                size={40}
                ring
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-bold text-text">
                    {currentUser.isOfficial ? currentUser.name : `${brand} Oficial`}
                  </span>
                  <VerifiedBadge
                    tier="platinum"
                    isOfficial
                    size={15}
                    holderHandle={currentUser.isOfficial ? currentUser.handle : OFFICIAL_HANDLE}
                  />
                </div>
                <div className="truncate text-xs text-text-3">
                  {currentUser.isOfficial
                    ? `Logado como ${currentUser.handle}`
                    : `${officialAccounts.length} contas oficiais · Acesso exclusivo`}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                currentUser.isOfficial
                  ? handleReturnToFounder()
                  : handleSwitchOfficial(OFFICIAL_CHANNEL_ID)
              }
              className="liquid-glass-light flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight size={13} />
              {currentUser.isOfficial ? 'Voltar' : 'Entrar'}
            </button>
          </div>
        )}

        {/* Sub-navigation */}
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-xl bg-surface-2 p-1.5 hairline">
          <button
            type="button"
            onClick={() => setTab('accounts')}
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition whitespace-nowrap shrink-0 touch-manipulation ${
              tab === 'accounts' ? 'bg-cta text-cta-text' : 'text-text-2 hover:text-text'
            }`}
          >
            <Users size={12} strokeWidth={1.5} />
            Contas ({thirdPartyAccounts.length})
          </button>
          {isFounder && (
            <button
              type="button"
              onClick={() => setTab('official')}
              className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition whitespace-nowrap shrink-0 touch-manipulation ${
                tab === 'official' ? 'bg-cta text-cta-text' : 'text-text-2 hover:text-text'
              }`}
            >
              <Shield size={12} strokeWidth={1.5} />
              Oficiais ({officialAccounts.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('sentinela')}
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition whitespace-nowrap shrink-0 touch-manipulation ${
              tab === 'sentinela' ? 'bg-down text-white' : 'text-text-2 hover:text-text'
            }`}
          >
            <ShieldAlert size={12} strokeWidth={1.5} />
            Sentinela{activeSentinelaCount > 0 ? ` (${activeSentinelaCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition whitespace-nowrap shrink-0 touch-manipulation ${
              tab === 'reports' ? 'bg-cta text-cta-text' : 'text-text-2 hover:text-text'
            }`}
          >
            <Flag size={12} strokeWidth={1.5} />
            Denúncias{openReportsCount > 0 ? ` (${openReportsCount})` : ''}
          </button>
          {isFounder && (
            <button
              type="button"
              onClick={() => setTab('requests')}
              className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition whitespace-nowrap shrink-0 touch-manipulation ${
                tab === 'requests' ? 'bg-cta text-cta-text' : 'text-text-2 hover:text-text'
              }`}
            >
              <SquarePen size={12} strokeWidth={1.5} />
              Pedidos ({requests.length})
            </button>
          )}
        </div>

        {/* TAB 1: MANAGE ACCOUNTS + VERIFIED BADGES */}
        {tab === 'accounts' && (
          <div className="space-y-4">
            {isFounder && (
              <form onSubmit={createAcct} className="space-y-2.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-text">
                  <UserPlus size={14} strokeWidth={1.5} />
                  Criar Conta de Usuário
                </span>
                <span className="text-[10px] text-text-3">Cargo fixo: USUÁRIO</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nome de exibição"
                  className="rounded-lg bg-surface-3 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3"
                />
                <input
                  value={newHandle}
                  onChange={(e) => setNewHandle(e.target.value)}
                  placeholder="@usuario"
                  className="rounded-lg bg-surface-3 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!newName.trim() || !newHandle.trim()}
                  className="liquid-glass-light flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
                >
                  <Plus size={13} strokeWidth={1.5} />
                  Criar Usuário
                </button>
              </div>
            </form>
            )}

            {adminNotice && (
              <div
                className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-medium ${
                  adminNotice.isError ? 'bg-down/15 text-down' : 'bg-up/10 text-up'
                }`}
              >
                {adminNotice.isError ? (
                  <AlertTriangle size={13} className="shrink-0" />
                ) : (
                  <Check size={13} className="shrink-0" />
                )}
                <span>{adminNotice.text}</span>
              </div>
            )}

            {thirdPartyAccounts.length === 0 ? (
              <p className="py-8 text-center text-xs text-text-3">Nenhuma conta registrada ainda.</p>
            ) : (
              <div className="space-y-2.5">
                {thirdPartyAccounts.map((acct) => {
                  const isCurrent = acct.id === currentUser.id;
                  const isFounderAccount = isFounderUser(acct);
                  const canModerateThis = canModerateTarget(currentUser, acct);
                  return (
                    <div key={acct.id} className="rounded-2xl bg-surface-2 p-3.5 hairline">
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar name={acct.name} src={acct.avatar} size={38} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-text">
                                {acct.name}
                              </span>
                              <VerifiedBadge
                                tier={acct.badgeTier}
                                verified={acct.verified}
                                isOfficial={acct.isOfficial}
                                size={14}
                                holderHandle={acct.handle}
                              />
                              {isFounderAccount && (
                                <Shield size={13} className="shrink-0 text-up" />
                              )}
                            </div>
                            <div className="truncate text-xs text-text-3">
                              {acct.handle} · {acct.role.toUpperCase()}
                              {acct.banned ? ' · Banida' : acct.suspended ? ' · Suspensa' : ''}
                              {acct.warningMessage ? ' · Aviso ativo' : ''}
                            </div>
                          </div>
                        </div>

                        {isCurrent && (
                          <span className="rounded-full bg-up/15 px-3 py-1 text-[11px] font-semibold text-up whitespace-nowrap shrink-0">
                            Sua Conta
                          </span>
                        )}
                      </div>

                      {isFounderAccount ? (
                        <div className="mt-3 flex items-center justify-between pt-2 text-[11px] text-up hairline-t">
                          <span>Conta Fundador Indestrutível</span>
                          <span>Platina · Protegida</span>
                        </div>
                      ) : (
                        <div className="mt-3 space-y-2.5 pt-2.5 hairline-t">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {isFounder && (
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="flex items-center gap-1.5 text-[11px] text-text-2">
                                  <span>Selo:</span>
                                  <select
                                    value={acct.badgeTier === 'platinum' ? 'gold' : acct.badgeTier}
                                    onChange={(e) => {
                                      const nextTier = e.target.value as VerificationTier;
                                      setAdminNotice({ text: `Salvando selo de ${acct.handle}...` });
                                      setUserBadgeTier(currentUser.id, acct.id, nextTier, {
                                        targetSnapshot: acct,
                                        onCloudResult: (res) => {
                                          if (!res.ok) {
                                            setAdminNotice({
                                              text:
                                                res.error ||
                                                'Selo não salvo na nuvem. Execute supabase/schema.sql no Supabase.',
                                              isError: true,
                                            });
                                          } else {
                                            setAdminNotice({
                                              text: `Selo de ${acct.handle} atualizado e visível para todos.`,
                                              isError: false,
                                            });
                                            onRefresh();
                                          }
                                        },
                                      });
                                      onRefresh();
                                    }}
                                    aria-label={`Nível de selo verificado para ${acct.handle}`}
                                    className="min-h-[40px] rounded-lg bg-surface-3 px-2.5 py-1.5 text-xs font-medium text-text outline-none hairline touch-manipulation"
                                  >
                                    <option value="none">Nenhum</option>
                                    <option value="blue">Azul - Padrão</option>
                                    <option value="monochrome">Preto e Branco - Influenciador</option>
                                    <option value="gold">Ouro - Amigo/Parceiro</option>
                                  </select>
                                </label>

                                <label className="flex items-center gap-1.5 text-[11px] text-text-2">
                                  <span>Cargo:</span>
                                  <select
                                    value={acct.role === 'moderator' ? 'moderator' : 'user'}
                                    onChange={(e) => {
                                      const nextRole =
                                        e.target.value === 'moderator' ? 'moderator' : 'user';
                                      setAdminNotice({ text: `Salvando cargo de ${acct.handle}...` });
                                      setUserRole(currentUser.id, acct.id, nextRole, {
                                        targetSnapshot: acct,
                                        onCloudResult: (res) => {
                                          if (!res.ok) {
                                            setAdminNotice({
                                              text:
                                                res.error ||
                                                'Cargo não salvo na nuvem. Execute supabase/schema.sql no Supabase.',
                                              isError: true,
                                            });
                                          } else {
                                            setAdminNotice({
                                              text: `Cargo de ${acct.handle} atualizado e sincronizado.`,
                                              isError: false,
                                            });
                                            onRefresh();
                                          }
                                        },
                                      });
                                      onRefresh();
                                    }}
                                    aria-label={`Cargo de moderação para ${acct.handle}`}
                                    className="min-h-[40px] rounded-lg bg-surface-3 px-2.5 py-1.5 text-xs font-medium text-text outline-none hairline touch-manipulation"
                                  >
                                    <option value="user">Usuário</option>
                                    <option value="moderator">Moderador / Dev</option>
                                  </select>
                                </label>
                              </div>
                            )}

                            {!isCurrent && canModerateThis ? (
                              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setModDraft((prev) =>
                                      prev?.targetId === acct.id && prev.mode === 'warn'
                                        ? null
                                        : { targetId: acct.id, mode: 'warn', reason: '' }
                                    )
                                  }
                                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-200 touch-manipulation hover:bg-amber-500/25"
                                >
                                  <AlertTriangle size={13} />
                                  Aviso
                                </button>

                                {acct.suspended && !acct.banned ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAdminNotice({ text: `Reativando ${acct.handle}...` });
                                      setAccountSuspended(acct.id, false, 'Reativado pela administração', {
                                        callerUserId: currentUser.id,
                                        targetSnapshot: acct,
                                        onCloudResult: (res) => {
                                          setAdminNotice({
                                            text: res.ok
                                              ? `${acct.handle} reativada e sincronizada.`
                                              : res.error || 'Falha ao reativar na nuvem.',
                                            isError: !res.ok,
                                          });
                                          onRefresh();
                                        },
                                      });
                                      setModDraft(null);
                                      onRefresh();
                                    }}
                                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-up/15 px-3 py-2 text-xs font-semibold text-up touch-manipulation hover:bg-up/25"
                                  >
                                    <UserCheck size={13} />
                                    Reativar
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setModDraft((prev) =>
                                        prev?.targetId === acct.id && prev.mode === 'suspend'
                                          ? null
                                          : { targetId: acct.id, mode: 'suspend', reason: '' }
                                      )
                                    }
                                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-surface-3 px-3 py-2 text-xs font-semibold text-text-2 touch-manipulation hover:text-text"
                                  >
                                    <Clock size={13} />
                                    Suspender
                                  </button>
                                )}

                                {acct.banned ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAdminNotice({ text: `Desbanindo ${acct.handle}...` });
                                      setAccountSuspended(acct.id, false, 'Desbanido pela administração', {
                                        callerUserId: currentUser.id,
                                        targetSnapshot: acct,
                                        onCloudResult: (res) => {
                                          setAdminNotice({
                                            text: res.ok
                                              ? `${acct.handle} desbanida e sincronizada.`
                                              : res.error || 'Falha ao desbanir na nuvem.',
                                            isError: !res.ok,
                                          });
                                          onRefresh();
                                        },
                                      });
                                      setModDraft(null);
                                      onRefresh();
                                    }}
                                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-up/15 px-3 py-2 text-xs font-semibold text-up touch-manipulation hover:bg-up/25"
                                  >
                                    <UserCheck size={13} />
                                    Desbanir
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setModDraft((prev) =>
                                        prev?.targetId === acct.id && prev.mode === 'ban'
                                          ? null
                                          : { targetId: acct.id, mode: 'ban', reason: '' }
                                      )
                                    }
                                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-down/15 px-3 py-2 text-xs font-semibold text-down touch-manipulation hover:bg-down/25"
                                  >
                                    <Ban size={13} />
                                    Banir
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    setModDraft((prev) =>
                                      prev?.targetId === acct.id && prev.mode === 'delete'
                                        ? null
                                        : { targetId: acct.id, mode: 'delete', reason: '' }
                                    )
                                  }
                                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-down/15 px-3 py-2 text-xs font-semibold text-down touch-manipulation hover:bg-down/25"
                                >
                                  <Trash2 size={13} />
                                  Excluir
                                </button>
                              </div>
                            ) : !isCurrent ? (
                              <span className="text-[11px] text-text-3">
                                Conta da Equipe · Protegida
                              </span>
                            ) : null}
                          </div>

                          {!isCurrent && canModerateThis && modDraft?.targetId === acct.id && (
                            <div
                              ref={modDraftRef}
                              className="space-y-2.5 rounded-xl bg-surface-1 p-3 ring-1 ring-down/35"
                            >
                              {modDraft.mode === 'delete' ? (
                                <p className="text-xs font-medium text-down">
                                  Confirmar exclusão permanente de {acct.handle}?
                                </p>
                              ) : (
                                <input
                                  value={modDraft.reason}
                                  onChange={(e) =>
                                    setModDraft((prev) =>
                                      prev ? { ...prev, reason: e.target.value } : null
                                    )
                                  }
                                  placeholder={
                                    modDraft.mode === 'warn'
                                      ? 'Mensagem do aviso oficial...'
                                      : 'Motivo (opcional)'
                                  }
                                  className="min-h-[42px] w-full rounded-lg bg-surface-2 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3 hairline"
                                />
                              )}
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => setModDraft(null)}
                                  className="min-h-[44px] flex-1 rounded-xl bg-surface-2 py-2 text-xs font-medium text-text-2 touch-manipulation"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  disabled={modDraft.mode === 'warn' && !modDraft.reason.trim()}
                                  onClick={() => {
                                    const draft = modDraft;
                                    const modOpts = {
                                      callerUserId: currentUser.id,
                                      targetSnapshot: acct,
                                      onCloudResult: (res: { ok: boolean; error?: string }) => {
                                        setAdminNotice({
                                          text: res.ok
                                            ? `Ação aplicada em ${acct.handle} e salva na nuvem.`
                                            : res.error || 'Falha ao salvar moderação na nuvem.',
                                          isError: !res.ok,
                                        });
                                        onRefresh();
                                      },
                                    };
                                    setAdminNotice({ text: `Aplicando ação em ${acct.handle}...` });
                                    if (draft.mode === 'warn') {
                                      warnAccount(currentUser.id, acct.id, draft.reason.trim(), modOpts);
                                    } else if (draft.mode === 'suspend') {
                                      setAccountSuspended(
                                        acct.id,
                                        true,
                                        draft.reason.trim() || 'Violação das diretrizes',
                                        modOpts
                                      );
                                    } else if (draft.mode === 'ban') {
                                      banAccountPermanently(
                                        currentUser.id,
                                        acct.id,
                                        draft.reason.trim() || 'Banimento permanente pela administração',
                                        modOpts
                                      );
                                    } else if (draft.mode === 'delete') {
                                      deleteAccountPermanently(acct.id, modOpts);
                                    }
                                    setModDraft(null);
                                    onRefresh();
                                  }}
                                  className={`min-h-[44px] flex-1 rounded-xl py-2 text-xs font-bold touch-manipulation disabled:opacity-40 ${
                                    modDraft.mode === 'ban' || modDraft.mode === 'delete'
                                      ? 'bg-down text-white'
                                      : 'bg-amber-500 text-white'
                                  }`}
                                >
                                  {modDraft.mode === 'warn'
                                    ? 'Enviar Aviso'
                                    : modDraft.mode === 'suspend'
                                      ? 'Confirmar Suspensão'
                                      : modDraft.mode === 'ban'
                                        ? 'Confirmar Banimento'
                                        : 'Confirmar Exclusão'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: OFFICIAL SYNQ ACCOUNTS & PERMISSIONS (Founder Only) */}
        {isFounder && tab === 'official' && (
          <div className="space-y-4">
            <form onSubmit={handleCreateOfficial} className="space-y-2.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-text">
                  <Plus size={14} strokeWidth={1.5} className="text-up" />
                  Nova Conta Oficial SYNQ
                </span>
                <span className="text-[10px] text-up">Selo Platinum</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={newOfficialName}
                  onChange={(e) => setNewOfficialName(e.target.value)}
                  placeholder="Nome (ex: SYNQ News)"
                  className="rounded-lg bg-surface-3 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3"
                />
                <input
                  value={newOfficialSlug}
                  onChange={(e) => setNewOfficialSlug(e.target.value)}
                  placeholder="slug (ex: news -> @synq.news)"
                  className="rounded-lg bg-surface-3 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3"
                />
              </div>
              <input
                value={newOfficialBio}
                onChange={(e) => setNewOfficialBio(e.target.value)}
                placeholder="Descrição oficial (opcional)"
                className="w-full rounded-lg bg-surface-3 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3"
              />
              {officialError && <p className="text-[11px] text-down">{officialError}</p>}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-text-3">
                  Apenas o Fundador e usuários autorizados podem acessar.
                </span>
                <button
                  type="submit"
                  disabled={!newOfficialName.trim() || !newOfficialSlug.trim()}
                  className="liquid-glass-light flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-40"
                >
                  <Plus size={13} strokeWidth={1.5} />
                  Criar Oficial
                </button>
              </div>
            </form>

            <div className="space-y-3">
              {officialAccounts.map((off) => {
                const isActive = currentUser.id === off.id;
                const permittedIds = off.authorizedUserIds ?? [];
                const permittedUsers = delegatableUsers.filter((u) => permittedIds.includes(u.id));
                const availableToGrant = delegatableUsers.filter((u) => !permittedIds.includes(u.id));
                const pickedId = grantPickByOfficial[off.id] || availableToGrant[0]?.id || '';

                return (
                  <div key={off.id} className="space-y-3 rounded-2xl bg-surface-2 p-3.5 hairline">
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={off.name} src={off.avatar || OFFICIAL_AVATAR} size={40} ring />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-text">{off.name}</span>
                            <VerifiedBadge
                              tier="platinum"
                              isOfficial
                              size={14}
                              holderHandle={off.handle}
                            />
                          </div>
                          <div className="truncate text-xs text-text-3">{off.handle}</div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          isActive ? handleReturnToFounder() : handleSwitchOfficial(off.id)
                        }
                        className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          isActive
                            ? 'bg-up/15 text-up'
                            : 'liquid-glass-light'
                        }`}
                      >
                        <ArrowLeftRight size={12} strokeWidth={1.5} />
                        {isActive ? 'Voltar' : 'Acessar'}
                      </button>
                    </div>

                    {off.bio && <p className="text-[11px] text-text-2">{off.bio}</p>}

                    {/* Per-account access permission manager */}
                    <div className="space-y-2 rounded-xl bg-surface-1 p-3 hairline">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-text">Permissões de Acesso</span>
                        <span className="text-text-3">
                          {permittedUsers.length === 0
                            ? 'Somente Fundador'
                            : `Fundador + ${permittedUsers.length} autorizado(s)`}
                        </span>
                      </div>

                      {permittedUsers.length > 0 && (
                        <div className="space-y-1.5">
                          {permittedUsers.map((pu) => (
                            <div
                              key={pu.id}
                              className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <Avatar name={pu.name} src={pu.avatar} size={22} />
                                <span className="truncate font-medium text-text">{pu.name}</span>
                                <span className="truncate text-[11px] text-text-3">{pu.handle}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  revokeOfficialAccess(currentUser.id, off.id, pu.id);
                                  onRefresh();
                                }}
                                className="rounded-md bg-down/15 px-2 py-0.5 text-[10px] font-semibold text-down hover:bg-down/25"
                              >
                                Revogar
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {availableToGrant.length > 0 ? (
                        <div className="flex items-center gap-2 pt-1">
                          <select
                            value={pickedId}
                            onChange={(e) =>
                              setGrantPickByOfficial((prev) => ({
                                ...prev,
                                [off.id]: e.target.value,
                              }))
                            }
                            aria-label={`Select user to authorize for ${off.handle}`}
                            className="flex-1 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[11px] text-text outline-none hairline"
                          >
                            {availableToGrant.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.handle})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              if (!pickedId) return;
                              grantOfficialAccess(currentUser.id, off.id, pickedId);
                              onRefresh();
                            }}
                            className="rounded-lg bg-up px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                          >
                            Dar Permissão
                          </button>
                        </div>
                      ) : (
                        <p className="text-[10px] text-text-3">
                          {delegatableUsers.length === 0
                            ? 'Nenhum outro usuário cadastrado para receber permissão.'
                            : 'Todos os usuários elegíveis já possuem permissão.'}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: ALERTAS CRÍTICOS — IA SENTINELA */}
        {tab === 'sentinela' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 p-3.5 hairline">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-text">
                  <ShieldAlert size={14} strokeWidth={1.5} className="text-down" />
                  Alertas Críticos — IA Sentinela
                </div>
                <p className="mt-0.5 text-[11px] text-text-3">
                  Captura forense automática, encerramento de sala e registro de IP/UID para eventos críticos.
                </p>
              </div>
            </div>

            {sentinelaAlerts.length === 0 ? (
              <div className="py-10 text-center text-xs text-text-3">
                Zero alertas críticos registrados pela IA Sentinela.
              </div>
            ) : (
              sentinelaAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="space-y-3 rounded-2xl border border-down/35 bg-surface-2 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle size={16} className="shrink-0 text-down" />
                      <div>
                        <div className="text-xs font-bold text-down">{alert.code}</div>
                        <div className="font-mono text-[10px] text-text-3">{alert.timestamp}</div>
                      </div>
                    </div>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        alert.status === 'banned'
                          ? 'bg-up/15 text-up'
                          : 'bg-down/20 text-down'
                      }`}
                    >
                      {alert.status === 'banned' ? 'Banido' : 'Congelado'}
                    </span>
                  </div>

                  <p className="text-xs text-text">{alert.reason}</p>

                  <div className="space-y-1.5 rounded-xl bg-surface-1 p-2.5 text-[11px] hairline">
                    <div>
                      <span className="text-text-3">Sala:</span>{' '}
                      <span className="font-medium text-text">
                        {alert.roomTitle} ({alert.roomId})
                      </span>
                    </div>
                    <div className="break-all">
                      <span className="text-text-3">Link Infrator:</span>{' '}
                      <span className="font-mono text-down">{alert.offendingLink}</span>
                    </div>
                    <div>
                      <span className="text-text-3">Gatilho:</span>{' '}
                      <span className="font-mono text-text-2">{alert.detectedTrigger}</span>
                    </div>
                  </div>

                  {/* Room Owner & Uploader */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-xl bg-surface-3 p-2.5 text-[11px]">
                      <div className="font-semibold text-text-2">Dono da Sala</div>
                      <div className="mt-0.5 font-semibold text-text">
                        {alert.roomOwner.name} ({alert.roomOwner.handle})
                      </div>
                      <div className="font-mono text-[10px] text-text-3">
                        UID: {alert.roomOwner.uid}
                      </div>
                      <div className="font-mono text-[10px] text-up">
                        IP: {alert.roomOwner.sessionIp}
                      </div>
                    </div>

                    <div className="rounded-xl bg-surface-3 p-2.5 text-[11px]">
                      <div className="font-semibold text-down">Quem enviou o link</div>
                      <div className="mt-0.5 font-semibold text-text">
                        {alert.uploader.name} ({alert.uploader.handle})
                      </div>
                      <div className="font-mono text-[10px] text-text-3">
                        UID: {alert.uploader.uid}
                      </div>
                      <div className="font-mono text-[10px] text-down">
                        IP: {alert.uploader.sessionIp}
                      </div>
                    </div>
                  </div>

                  {/* Live Participants Dossier */}
                  <div className="space-y-1 rounded-xl bg-surface-3 p-2.5 text-[11px]">
                    <div className="font-semibold text-text-2">
                      Participantes Registrados ({alert.participants.length})
                    </div>
                    <div className="space-y-1">
                      {alert.participants.map((p) => (
                        <div
                          key={p.uid}
                          className="flex flex-wrap items-center justify-between gap-1 text-[10px]"
                        >
                          <span className="text-text">
                            {p.name} ({p.handle})
                          </span>
                          <span className="font-mono text-text-3">
                            {p.uid} · {p.sessionIp}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Forensic Actions */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {alert.status !== 'banned' && (
                      <button
                        type="button"
                        onClick={() => {
                          banSentinelaActors(currentUser.id, alert.id);
                          onRefresh();
                        }}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-down px-3 py-2 text-[11px] font-semibold text-white whitespace-nowrap"
                      >
                        <Ban size={13} strokeWidth={1.5} />
                        Banir Infrator e Dono da Sala
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => exportDossier(alert)}
                      className="liquid-glass-light flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-semibold whitespace-nowrap"
                    >
                      {exportedAlertId === alert.id ? (
                        <Check size={13} />
                      ) : (
                        <Download size={13} />
                      )}
                      {exportedAlertId === alert.id
                        ? 'Dossiê Exportado'
                        : 'Exportar Relatório para Autoridades'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: REPORTS CENTER */}
        {tab === 'reports' && (
          <div className="space-y-3">
            {reports.length === 0 ? (
              <div className="py-10 text-center text-xs text-text-3">
                Nenhuma denúncia registrada. Denúncias de Momentos, Posts, Takes, Chats ou Perfis aparecem aqui.
              </div>
            ) : (
              reports.map((rep) => (
                <div key={rep.id} className="space-y-2.5 rounded-2xl bg-surface-2 p-3.5 hairline">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-text">
                        {rep.targetType.toUpperCase()} · {rep.targetHandle}
                      </div>
                      <div className="text-[11px] text-text-3">
                        Denunciado por {rep.reporterHandle} · {timeAgo(rep.createdAt)}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold capitalize ${
                        rep.status === 'open'
                          ? 'text-down'
                          : rep.status === 'resolved'
                            ? 'text-up'
                            : 'text-text-3'
                      }`}
                    >
                      {rep.status === 'open' ? 'Aberta' : rep.status === 'resolved' ? 'Resolvida' : 'Arquivada'}
                    </span>
                  </div>

                  <p className="text-xs text-text">{rep.reason}</p>
                  <p className="truncate rounded-lg bg-surface-3 px-2.5 py-1.5 text-[11px] text-text-2">
                    {rep.contentPreview}
                  </p>

                  {rep.status === 'open' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          resolveReportAction(rep.id, 'delete_content', currentUser.id);
                          onRefresh();
                        }}
                        className="flex items-center gap-1 rounded-lg bg-down/15 px-2.5 py-1.5 text-[11px] font-medium text-down hover:bg-down/25"
                      >
                        <Trash2 size={12} />
                        Excluir Conteúdo
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          resolveReportAction(rep.id, 'suspend_user', currentUser.id);
                          onRefresh();
                        }}
                        className="flex items-center gap-1 rounded-lg bg-surface-3 px-2.5 py-1.5 text-[11px] font-medium text-text hover:bg-down/25"
                      >
                        <Ban size={12} strokeWidth={1.5} />
                        Suspender Usuário
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          resolveReportAction(rep.id, 'dismiss', currentUser.id);
                          onRefresh();
                        }}
                        className="flex items-center gap-1 rounded-lg bg-surface-3 px-2.5 py-1.5 text-[11px] font-medium text-text-2 hover:text-text"
                      >
                        <CheckCircle2 size={12} />
                        Arquivar
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 4: PEDIDOS (Founder Only) */}
        {isFounder && tab === 'requests' && (
          <div className="space-y-3">
            {requests.length === 0 ? (
              <p className="py-10 text-center text-xs text-text-3">Nenhum pedido da comunidade ainda.</p>
            ) : (
              requests.map((req) => (
                <div key={req.id} className="space-y-2 rounded-2xl bg-surface-2 p-3.5 hairline">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-text">{req.title}</div>
                      <div className="text-[11px] text-text-3">
                        {req.category} · {req.authorHandle} · {req.upvoterIds.length} votos
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-up">
                      {req.status === 'Pending' ? 'Pendente' : req.status === 'Approved' ? 'Aprovado' : 'Adicionado'}
                    </span>
                  </div>
                  {req.note && <p className="text-xs text-text-2">{req.note}</p>}

                  <div className="flex gap-1.5 pt-1">
                    {(['Pending', 'Approved', 'Added'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => {
                          updateCommunityRequestStatus(req.id, status);
                          onRefresh();
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                          req.status === status
                            ? 'bg-cta text-cta-text'
                            : 'bg-surface-3 text-text-2 hover:text-text'
                        }`}
                      >
                        {status === 'Pending' ? 'Pendente' : status === 'Approved' ? 'Aprovado' : 'Adicionado'}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
