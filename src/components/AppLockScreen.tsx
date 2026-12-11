import { useState } from 'react';
import { KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react';
import {
  APP_LOGO,
  getBrandName,
  verifyAndConsumeRecoveryCode,
  verifyUserPin,
  type AuthUser,
} from '@/store';
import { Avatar } from '@/components/Avatar';

interface AppLockScreenProps {
  user: AuthUser;
  onUnlocked: () => void;
  onLogout: () => void;
}

export function AppLockScreen({ user, onUnlocked, onLogout }: AppLockScreenProps) {
  const [mode, setMode] = useState<'pin' | 'recovery'>('pin');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const brandName = getBrandName();
  const hasRecovery = Boolean(
    user.settings?.twoFactorEnabled && (user.security?.recoveryCodesHashes?.length ?? 0) > 0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || busy) return;
    setError('');
    setBusy(true);
    try {
      if (mode === 'pin') {
        const res = await verifyUserPin(user.id, input);
        if (res.ok) {
          setInput('');
          onUnlocked();
        } else if (res.remainingSec) {
          setError(`Muitas tentativas. Aguarde ${res.remainingSec}s para tentar novamente.`);
        } else {
          setError('PIN incorreto.');
        }
      } else {
        const ok = await verifyAndConsumeRecoveryCode(user.id, input);
        if (ok) {
          setInput('');
          onUnlocked();
        } else {
          setError('Código de recuperação inválido ou já utilizado.');
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-bg px-6 text-text">
      <div className="liquid-glass w-full max-w-sm space-y-6 rounded-3xl p-6 text-center shadow-2xl">
        <div className="flex flex-col items-center gap-3">
          <div className="relative">
            <Avatar name={user.name} src={user.avatar} size={64} ring />
            <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-accent text-white ring-2 ring-bg">
              <Lock size={13} strokeWidth={1.5} />
            </span>
          </div>
          <div>
            <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-accent">
              <ShieldCheck size={13} strokeWidth={1.5} />
              {brandName} Protegido
            </div>
            <h1 className="mt-1 text-lg font-bold text-text">{user.name}</h1>
            <p className="text-xs text-text-3">{user.handle}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-left">
          <label className="block text-center text-xs font-medium text-text-2">
            {mode === 'pin'
              ? 'Digite seu PIN de bloqueio (4–6 dígitos)'
              : 'Digite um código de recuperação 2FA'}
          </label>
          <input
            type={mode === 'pin' ? 'password' : 'text'}
            inputMode={mode === 'pin' ? 'numeric' : 'text'}
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={mode === 'pin' ? 6 : 20}
            placeholder={mode === 'pin' ? '••••' : 'SYNQ-XXXX-XXXX'}
            className="w-full rounded-2xl bg-surface-2 px-4 py-3 text-center text-base font-semibold tracking-widest text-text outline-none hairline focus:border-accent"
          />

          {error && <p className="text-center text-xs text-down">{error}</p>}

          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="liquid-glass-light flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full text-sm font-semibold disabled:opacity-40"
          >
            <Lock size={15} strokeWidth={1.5} />
            {busy ? 'Verificando…' : 'Desbloquear'}
          </button>
        </form>

        <div className="flex items-center justify-between pt-2 text-xs hairline-t">
          {hasRecovery ? (
            <button
              type="button"
              onClick={() => {
                setMode((m) => (m === 'pin' ? 'recovery' : 'pin'));
                setInput('');
                setError('');
              }}
              className="flex items-center gap-1 text-text-2 hover:text-text"
            >
              <KeyRound size={12} strokeWidth={1.5} />
              {mode === 'pin' ? 'Usar código 2FA' : 'Voltar para PIN'}
            </button>
          ) : (
            <div className="flex items-center gap-1.5 text-text-3">
              <img src={APP_LOGO} alt={brandName} className="h-4 w-4 rounded object-cover" />
              <span>Bloqueio SHA-256</span>
            </div>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1 text-text-3 hover:text-down"
          >
            <LogOut size={12} strokeWidth={1.5} />
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}
