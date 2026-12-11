import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import {
  applyDocumentTheme,
  getBrandName,
  getDeviceKnownAccounts,
  getStoredThemeMode,
  APP_LOGO,
  upsertSyncedAccount,
  type AuthUser,
} from '@/store';
import {
  CloudAuthError,
  cloudLogin,
  cloudRegister,
  cloudRequestPasswordReset,
  cloudSignInWithOAuth,
} from '@/services/cloudSync';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { sanitizeSingleLineInput } from '@/utils/sanitize';

interface LoginViewProps {
  onSuccess: (user: AuthUser) => void;
  externalNotice?: string;
  initialIdentifier?: string;
  onOpenLegal?: () => void;
  onCancelReturn?: () => void;
}

type AuthMode = 'login' | 'register' | 'forgot';

function normalizeHandleInput(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._]/g, '');
  return cleaned ? `@${cleaned}` : '';
}

export function LoginView({
  onSuccess,
  externalNotice,
  initialIdentifier,
  onOpenLegal,
  onCancelReturn,
}: LoginViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState(initialIdentifier ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<'google' | 'apple' | null>(null);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [infoMsg, setInfoMsg] = useState('');
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => getStoredThemeMode());

  const brandName = getBrandName();
  const existingAccounts = getDeviceKnownAccounts();

  const toggleThemeMode = () => {
    const next = themeMode === 'dark' ? 'light' : 'dark';
    setThemeMode(next);
    applyDocumentTheme(next);
  };

  useEffect(() => {
    if (!onCancelReturn) return;
    const handleBack = (ev: Event) => {
      ev.preventDefault();
      onCancelReturn();
    };
    window.addEventListener('synq:back', handleBack);
    return () => window.removeEventListener('synq:back', handleBack);
  }, [onCancelReturn]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const rawErr =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error') ||
      '';
    if (rawErr) {
      const lower = rawErr.toLowerCase();
      if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
        setError(
          'O provedor externo ainda não está ativado no painel do Supabase (Authentication > Providers). Ative o provedor lá ou entre com e-mail e senha abaixo.'
        );
      } else if (lower.includes('access_denied')) {
        setError('Login externo cancelado. Você pode entrar normalmente com e-mail e senha.');
      } else {
        setError(sanitizeSingleLineInput(rawErr, 220));
      }
      setOauthBusy(null);
      setLoading(false);
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('error');
        cleanUrl.searchParams.delete('error_code');
        cleanUrl.searchParams.delete('error_description');
        const cleanHash =
          hashParams.has('error') || hashParams.has('error_description') ? '' : window.location.hash;
        window.history.replaceState({}, document.title, `${cleanUrl.pathname}${cleanUrl.search}${cleanHash}`);
      } catch {
        // ignore URL cleanup failure
      }
    }
  }, []);

  useEffect(() => {
    if (!oauthBusy || typeof window === 'undefined') return;
    const clearBusy = () => {
      if (document.visibilityState !== 'hidden') {
        setOauthBusy(null);
      }
    };
    const fallbackTimer = window.setTimeout(() => {
      setOauthBusy(null);
    }, 4500);
    window.addEventListener('pageshow', clearBusy);
    window.addEventListener('focus', clearBusy);
    document.addEventListener('visibilitychange', clearBusy);
    return () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener('pageshow', clearBusy);
      window.removeEventListener('focus', clearBusy);
      document.removeEventListener('visibilitychange', clearBusy);
    };
  }, [oauthBusy]);

  const handleOAuthLogin = async (provider: 'google' | 'apple') => {
    if (oauthBusy || loading) return;
    setError('');
    setInfoMsg('');
    setOauthBusy(provider);
    try {
      await cloudSignInWithOAuth(provider);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Não foi possível iniciar o login com ${provider === 'google' ? 'Google' : 'Apple'}.`
      );
      setOauthBusy(null);
    }
  };

  const switchMode = (nextMode: AuthMode, prefillEmail?: string) => {
    setMode(nextMode);
    setError('');
    setErrorCode(undefined);
    setInfoMsg('');
    if (prefillEmail) {
      const clean = prefillEmail.trim();
      if (nextMode === 'register') {
        setEmail(clean);
        if (!handle && clean.includes('@')) {
          setHandle(`@${clean.split('@')[0].replace(/[^a-z0-9._]/gi, '').toLowerCase()}`);
        }
        if (!name && clean.includes('@')) {
          setName(clean.split('@')[0]);
        }
      } else if (nextMode === 'login') {
        setIdentifier(clean);
      } else if (nextMode === 'forgot') {
        setResetEmail(clean);
      }
    }
  };

  const openForgotFromLogin = () => {
    const candidate = identifier.includes('@') && !identifier.startsWith('@') ? identifier.trim() : '';
    switchMode('forgot', candidate);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setErrorCode(undefined);
    setInfoMsg('');

    if (mode === 'forgot') {
      const targetEmail = sanitizeSingleLineInput(resetEmail, 120).toLowerCase();
      if (!targetEmail || !targetEmail.includes('@')) {
        setError('Informe um endereço de e-mail válido para receber o link de redefinição.');
        return;
      }
      setLoading(true);
      try {
        const res = await cloudRequestPasswordReset(targetEmail);
        setInfoMsg(res.message);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Não foi possível enviar o link de recuperação.');
        if (err instanceof CloudAuthError) setErrorCode(err.code);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'login') {
      const cleanIdentifier = sanitizeSingleLineInput(identifier, 120);
      if (!cleanIdentifier || !password.trim()) {
        setError('Informe seu e-mail (ou @usuário) e senha para entrar.');
        return;
      }
      setLoading(true);
      try {
        const user = await cloudLogin({
          identifier: cleanIdentifier,
          password: password.trim(),
        });
        const synced = upsertSyncedAccount(user);
        onSuccess(synced);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Falha ao entrar na conta.');
        if (err instanceof CloudAuthError) setErrorCode(err.code);
      } finally {
        setLoading(false);
      }
      return;
    }

    const cleanName = sanitizeSingleLineInput(name, 60);
    const normHandle = normalizeHandleInput(handle);
    const cleanEmail = sanitizeSingleLineInput(email, 120).toLowerCase();
    const cleanPass = password.trim();

    if (!cleanName) {
      setError('Informe seu nome de exibição.');
      return;
    }
    if (!normHandle || normHandle.length < 3) {
      setError('Escolha um @usuário com pelo menos 2 caracteres.');
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }
    if (cleanPass.length < 6) {
      setError('A senha precisa ter pelo menos 6 caracteres.');
      return;
    }
    if (cleanPass !== confirmPassword.trim()) {
      setError('As senhas digitadas não coincidem.');
      return;
    }
    if (!acceptedTerms) {
      setError('Aceite a Política de Privacidade e os Termos de Uso para criar sua conta.');
      return;
    }

    setLoading(true);
    try {
      const user = await cloudRegister({
        name: cleanName,
        handle: normHandle,
        email: cleanEmail,
        password: cleanPass,
      });
      const synced = upsertSyncedAccount(user);
      onSuccess(synced);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar a conta.');
      if (err instanceof CloudAuthError) setErrorCode(err.code);
    } finally {
      setLoading(false);
    }
  };

  const handleQuickFill = (acct: AuthUser) => {
    switchMode('login', acct.handle);
    setPassword('');
  };

  const passwordValid = password.trim().length >= 6;
  const passwordsMatch = password.trim().length > 0 && password.trim() === confirmPassword.trim();

  return (
    <div className="relative min-h-dvh w-full overflow-hidden bg-bg text-text">
      {/* Soft Ice-Cyan & Petrol Atmosphere in Light Mode */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(167,220,227,0.55),transparent_70%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(44,100,126,0.22),transparent_70%)]"
      />

      <div className="relative mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-6 pt-8 pb-[max(2rem,env(safe-area-inset-bottom))] md:justify-center md:gap-6">
        <div>
          {onCancelReturn && (
            <button
              type="button"
              onClick={onCancelReturn}
              className="liquid-glass-btn mb-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-text"
            >
              <AnimatedIcon icon={ArrowLeft} size={14} className="text-accent" />
              Voltar ao perfil ativo
            </button>
          )}

          <div className="mb-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 overflow-hidden rounded-2xl bg-[#132133] hairline shadow-md">
                <img
                  src={APP_LOGO}
                  alt={`Logotipo ${brandName}`}
                  className="h-full w-full object-cover"
                />
              </div>
              <div>
                <span className="text-xl font-bold tracking-tight text-text">{brandName}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={toggleThemeMode}
                aria-label={themeMode === 'dark' ? 'Mudar para Modo Claro' : 'Ativar Modo Escuro'}
                title={themeMode === 'dark' ? 'Modo Claro' : 'Modo Escuro'}
                className="liquid-glass-btn flex h-9 w-9 items-center justify-center rounded-full text-text"
              >
                <AnimatedIcon
                  icon={themeMode === 'dark' ? Sun : Moon}
                  size={16}
                  className="text-accent"
                />
              </button>
            </div>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-text [text-wrap:balance]">
            {mode === 'login'
              ? `Entrar no ${brandName}`
              : mode === 'register'
                ? `Criar conta no ${brandName}`
                : 'Recuperar senha'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-text-2">
            {mode === 'forgot'
              ? 'Digite o e-mail da sua conta para receber um link seguro de redefinição de senha.'
              : 'Sincronizado na nuvem entre PC, celular e APK em tempo real.'}
          </p>

          {externalNotice && (
            <div className="mt-4 rounded-2xl bg-down/10 px-4 py-3 text-xs font-medium text-down hairline">
              {externalNotice}
            </div>
          )}

          {mode !== 'forgot' ? (
            <div className="liquid-glass mt-5 grid grid-cols-2 rounded-full p-1">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`min-h-[40px] rounded-full text-xs font-semibold transition ${
                  mode === 'login'
                    ? 'liquid-glass-light shadow-sm'
                    : 'text-text-3 hover:text-text'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`min-h-[40px] rounded-full text-xs font-semibold transition ${
                  mode === 'register'
                    ? 'liquid-glass-light shadow-sm'
                    : 'text-text-3 hover:text-text'
                }`}
              >
                Criar Conta
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login', resetEmail)}
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-text-2 transition hover:text-text"
            >
              <AnimatedIcon icon={ArrowLeft} size={14} className="text-accent" />
              Voltar para Entrar
            </button>
          )}

          {existingAccounts.length > 0 && mode === 'login' && (
            <div className="mt-5 space-y-2">
              <div className="text-xs font-medium text-text-2">Contas salvas neste aparelho</div>
              <div className="space-y-2">
                {existingAccounts.slice(0, 4).map((acct) => (
                  <div
                    key={acct.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleQuickFill(acct)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleQuickFill(acct);
                      }
                    }}
                    className="liquid-glass flex w-full cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition hover:brightness-[1.02]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={acct.name} src={acct.avatar} size={36} />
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
                        </div>
                        <div className="truncate text-xs text-text-3">
                          {acct.handle} {acct.suspended ? '· Suspensa' : ''}
                        </div>
                      </div>
                    </div>
                    <UserCheck size={16} strokeWidth={1.5} className="shrink-0 text-accent" />
                  </div>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            {mode === 'forgot' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-text-2">
                  E-mail cadastrado
                </label>
                <div className="flex items-center gap-2 rounded-xl bg-surface-1/90 px-4 py-3 hairline focus-within:border-accent">
                  <Mail size={15} strokeWidth={1.5} className="shrink-0 text-text-3" />
                  <input
                    type="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="seu@email.com"
                    autoComplete="email"
                    className="w-full bg-transparent text-sm text-text outline-none placeholder:text-text-3/70"
                  />
                </div>
              </div>
            ) : mode === 'login' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-text-2">
                  E-mail ou @usuário
                </label>
                <input
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="seu@email.com ou @usuario"
                  autoComplete="username"
                  className="w-full rounded-xl bg-surface-1/90 px-4 py-3 text-sm text-text hairline outline-none placeholder:text-text-3/70 focus:border-accent"
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-2">
                    Nome de exibição
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Como você quer aparecer"
                    autoComplete="name"
                    className="w-full rounded-xl bg-surface-1/90 px-4 py-3 text-sm text-text hairline outline-none placeholder:text-text-3/70 focus:border-accent"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-text-2">@usuário</label>
                  <input
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    onBlur={() => {
                      if (handle.trim()) setHandle(normalizeHandleInput(handle));
                    }}
                    placeholder="@seuusuario"
                    autoComplete="username"
                    className="w-full rounded-xl bg-surface-1/90 px-4 py-3 text-sm text-text hairline outline-none placeholder:text-text-3/70 focus:border-accent"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-text-2">E-mail</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@email.com"
                    autoComplete="email"
                    className="w-full rounded-xl bg-surface-1/90 px-4 py-3 text-sm text-text hairline outline-none placeholder:text-text-3/70 focus:border-accent"
                  />
                </div>
              </>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-text-2">Senha</label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={openForgotFromLogin}
                      className="text-xs font-medium text-accent underline-offset-4 transition hover:underline"
                    >
                      Esqueceu a senha?
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 rounded-xl bg-surface-1/90 px-4 py-3 hairline focus-within:border-accent">
                  <Lock size={15} strokeWidth={1.5} className="shrink-0 text-text-3" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'Mínimo 6 caracteres' : '••••••••'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    className="w-full bg-transparent text-sm text-text outline-none placeholder:text-text-3/70"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="shrink-0 text-text-3 transition hover:text-text"
                  >
                    <AnimatedIcon icon={showPassword ? EyeOff : Eye} size={16} />
                  </button>
                </div>
              </div>
            )}

            {mode === 'register' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-2">
                    Confirmar senha
                  </label>
                  <div className="flex items-center gap-2 rounded-xl bg-surface-1/90 px-4 py-3 hairline focus-within:border-accent">
                    <Lock size={15} strokeWidth={1.5} className="shrink-0 text-text-3" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita sua senha"
                      autoComplete="new-password"
                      className="w-full bg-transparent text-sm text-text outline-none placeholder:text-text-3/70"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-3">
                  <span className={`inline-flex items-center gap-1 ${passwordValid ? 'text-up' : ''}`}>
                    <CheckCircle2 size={12} strokeWidth={1.5} /> Mínimo 6 caracteres
                  </span>
                  <span className={`inline-flex items-center gap-1 ${passwordsMatch ? 'text-up' : ''}`}>
                    <CheckCircle2 size={12} strokeWidth={1.5} /> Senhas conferem
                  </span>
                </div>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-surface-1/80 px-3 py-2.5 text-xs text-text-2 hairline">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#2C647E]"
                  />
                  <span className="leading-relaxed">
                    Li e concordo integralmente com os{' '}
                    <button
                      type="button"
                      onClick={() => onOpenLegal?.()}
                      className="font-semibold text-accent underline underline-offset-2"
                    >
                      Termos de Uso, Política de Privacidade, Cookies e Direitos LGPD
                    </button>{' '}
                    da <strong>GESTOR OF / M2 DIGITAN</strong> (versão 2.4 — minimização de dados, remoção automática de
                    EXIF/GPS e regras de conduta e direitos autorais).
                  </span>
                </label>
              </>
            )}

            {error && (
              <div className="rounded-2xl bg-down/10 px-3.5 py-2.5 text-xs leading-relaxed text-down hairline">
                <p>{error}</p>
                {mode === 'login' &&
                  (errorCode === 'ACCOUNT_NOT_FOUND' || errorCode === 'INVALID_CREDENTIALS') && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          switchMode(
                            'register',
                            identifier.includes('@') && !identifier.startsWith('@') ? identifier : ''
                          )
                        }
                        className="liquid-glass-pill rounded-full px-3 py-1 text-[11px] font-semibold text-text"
                      >
                        Criar conta agora
                      </button>
                      <button
                        type="button"
                        onClick={openForgotFromLogin}
                        className="liquid-glass-pill rounded-full px-3 py-1 text-[11px] font-semibold text-text"
                      >
                        Redefinir senha
                      </button>
                    </div>
                  )}
                {mode === 'register' && errorCode === 'EMAIL_EXISTS' && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => switchMode('login', email)}
                      className="liquid-glass-pill rounded-full px-3 py-1 text-[11px] font-semibold text-text"
                    >
                      Ir para Entrar
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('forgot', email)}
                      className="liquid-glass-pill rounded-full px-3 py-1 text-[11px] font-semibold text-text"
                    >
                      Esqueceu a senha?
                    </button>
                  </div>
                )}
              </div>
            )}

            {infoMsg && (
              <div className="rounded-2xl bg-up/10 px-3.5 py-2.5 text-xs leading-relaxed text-up hairline">
                {infoMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="liquid-glass-light mt-2 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold transition active:scale-[0.99] disabled:opacity-50"
            >
              {loading ? (
                'Conectando…'
              ) : mode === 'login' ? (
                <>
                  Entrar na Conta
                  <AnimatedIcon icon={ArrowRight} size={16} />
                </>
              ) : mode === 'register' ? (
                <>
                  Criar Conta na Nuvem
                  <AnimatedIcon icon={ArrowRight} size={16} />
                </>
              ) : (
                <>
                  Enviar link de recuperação
                  <AnimatedIcon icon={KeyRound} size={16} />
                </>
              )}
            </button>
          </form>

          {mode !== 'forgot' && (
            <div className="mt-5 space-y-3">
              <div className="flex items-center gap-3 text-[11px] text-text-3">
                <span className="h-px flex-1 bg-hairline" />
                <span>ou continuar com</span>
                <span className="h-px flex-1 bg-hairline" />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={oauthBusy !== null || loading}
                  onClick={() => void handleOAuthLogin('google')}
                  className="liquid-glass-btn flex min-h-[46px] items-center justify-center gap-2 rounded-full px-3 text-xs font-semibold text-text disabled:opacity-50"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.4c-.24 1.25-.96 2.31-2.04 3.01l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.47 0-.72-.06-1.41-.19-2.08H12z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 22c2.75 0 5.06-.91 6.75-2.46l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64C4.57 19.72 8.01 22 12 22z"
                    />
                    <path
                      fill="#4A90E2"
                      d="M6.3 13.75A5.98 5.98 0 0 1 6 12c0-.61.11-1.2.3-1.75V7.61H2.89A9.97 9.97 0 0 0 2 12c0 1.61.39 3.14.89 4.39l3.41-2.64z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M12 6.05c1.5 0 2.84.51 3.9 1.52l2.92-2.92C17.05 3.01 14.75 2 12 2 8.01 2 4.57 4.28 2.89 7.61l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2z"
                    />
                  </svg>
                  <span>{oauthBusy === 'google' ? 'Abrindo…' : 'Google'}</span>
                </button>

                <button
                  type="button"
                  disabled={oauthBusy !== null || loading}
                  onClick={() => void handleOAuthLogin('apple')}
                  className="liquid-glass-btn flex min-h-[46px] items-center justify-center gap-2 rounded-full px-3 text-xs font-semibold text-text disabled:opacity-50"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
                  </svg>
                  <span>{oauthBusy === 'apple' ? 'Abrindo…' : 'Apple'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className="mt-8 border-t border-hairline pt-4 text-center">
          <button
            type="button"
            onClick={() => onOpenLegal?.()}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-text-3 transition hover:text-text"
          >
            <ShieldCheck size={13} strokeWidth={1.5} className="text-accent" />
            <span>GESTOR OF · M2 DIGITAN · Termos, Privacidade, Cookies &amp; LGPD</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
