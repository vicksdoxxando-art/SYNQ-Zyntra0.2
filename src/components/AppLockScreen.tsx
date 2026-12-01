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
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0B0B0D] px-6 text-text">
      <div className="w-full max-w-sm space-y-6 rounded-3xl bg-surface-1 p-6 text-center hairline shadow-2xl">
        <div className="flex flex-col items-center gap-3">
          <div className="relative">
            <Avatar name={user.name} src={user.avatar} size={64} ring />
            <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-up text-black ring-2 ring-[#0B0B0D]">
              <Lock size={13} strokeWidth={2.5} />
            </span>
          </div>
          <div>
            <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-up">
              <ShieldCheck size={13} />
              {brandName} Protegido
            </div>
            <h1 className="mt-1 text-lg font-bold text-white">{user.name}</h1>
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
            className="w-full rounded-2xl bg-surface-2 px-4 py-3 text-center text-base font-semibold tracking-widest text-white outline-none hairline focus:border-white/30"
          />

          {error && <p className="text-center text-xs text-down">{error}</p>}

          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-white text-sm font-semibold text-black disabled:opacity-40"
          >
            <Lock size={15} />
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
              className="flex items-center gap-1 text-text-2 hover:text-white"
            >
              <KeyRound size={12} />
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
            <LogOut size={12} />
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}
