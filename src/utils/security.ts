import type { AuthUser, Post } from '@/store';

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_PREFIX = `pbkdf2$${PBKDF2_ITERATIONS}$`;

export function generateSalt(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(secret: string, salt: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(`${salt}::synq-sec`),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(derivedBits), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashSecret(secret: string, salt: string): Promise<string> {
  const hex = await derivePbkdf2Hex(secret, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}${hex}`;
}

export async function verifySecret(
  secret: string,
  salt: string,
  storedHash: string
): Promise<{ match: boolean; needsUpgrade: boolean }> {
  if (!storedHash) return { match: false, needsUpgrade: false };
  if (storedHash.startsWith('pbkdf2$')) {
    const parts = storedHash.split('$');
    const iterations = Number(parts[1]) || PBKDF2_ITERATIONS;
    const expectedHex = parts[2] || '';
    const candidateHex = await derivePbkdf2Hex(secret, salt, iterations);
    return {
      match: timingSafeEqualString(candidateHex, expectedHex),
      needsUpgrade: iterations < PBKDF2_ITERATIONS,
    };
  }
  // Backward compatibility with legacy single-pass SHA-256 hashes (auto-upgraded on match)
  const legacyCandidate = await sha256Hex(`${salt}::synq-sec::${secret}`);
  const match = timingSafeEqualString(legacyCandidate, storedHash);
  return { match, needsUpgrade: match };
}

const COMMON_WEAK_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '1234', '4321', '0123', '3210', '2580', '0852', '1212', '1122', '1004', '2000',
  '1999', '2024', '2025', '2026', '000000', '111111', '123456', '654321',
]);

export function isWeakPin(pin: string): boolean {
  const clean = pin.trim();
  if (!clean) return false;
  if (COMMON_WEAK_PINS.has(clean)) return true;
  if (/^(\d)\1+$/.test(clean)) return true;
  return false;
}

export function generateRecoveryCodes(count = 6): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += alphabet[bytes[j] % alphabet.length];
    }
    codes.push(`SYNQ-${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export interface SecurityCheckItem {
  id: string;
  label: string;
  passed: boolean;
  points: number;
}

export function evaluateSecurityScore(user: AuthUser): {
  score: number;
  level: 'Básico' | 'Intermediário' | 'Blindado';
  checks: SecurityCheckItem[];
} {
  const s = user.settings;
  const sec = user.security;

  const checks: SecurityCheckItem[] = [
    {
      id: 'exif',
      label: 'Anti-OSINT EXIF Stripper ativo',
      passed: s?.stripExifOnUpload !== false,
      points: 15,
    },
    {
      id: 'pin',
      label: 'Bloqueio por PIN PBKDF2 (App / Chat & Cripto)',
      passed: Boolean((s?.appLockEnabled || s?.protectChatCryptoWithPin) && sec?.pinHash),
      points: 25,
    },
    {
      id: 'passcode',
      label: 'Senha de acesso da conta',
      passed: Boolean(sec?.passcodeHash),
      points: 15,
    },
    {
      id: '2fa',
      label: 'Códigos de recuperação 2FA',
      passed: Boolean(s?.twoFactorEnabled && (sec?.recoveryCodesHashes?.length ?? 0) > 0),
      points: 20,
    },
    {
      id: 'links',
      label: 'Escudo anti-phishing de links externos',
      passed: Boolean(s?.confirmExternalLinks),
      points: 10,
    },
    {
      id: 'blur',
      label: 'Cortina de privacidade em 2º plano',
      passed: Boolean(s?.privacyScreenBlur),
      points: 10,
    },
    {
      id: 'privacy',
      label: 'DMs restritas ou conta privada',
      passed: Boolean(s?.privateAccount || (s?.allowDmsFrom && s.allowDmsFrom !== 'everyone')),
      points: 5,
    },
  ];

  const score = checks.reduce((acc, c) => acc + (c.passed ? c.points : 0), 0);
  const level = score >= 80 ? 'Blindado' : score >= 45 ? 'Intermediário' : 'Básico';
  return { score, level, checks };
}

export function buildSafeUserExport(user: AuthUser, posts: Post[]) {
  const { security: _omitted, ...safeProfile } = user;
  const userPosts = posts.filter((p) => p.authorId === user.id);
  return {
    exportedAt: new Date().toISOString(),
    app: 'SYNQ',
    profile: safeProfile,
    securityStatus: {
      hasPinLock: Boolean(user.security?.pinHash),
      hasPasscode: Boolean(user.security?.passcodeHash),
      twoFactorEnabled: Boolean(user.settings?.twoFactorEnabled),
      privacyScreenBlur: Boolean(user.settings?.privacyScreenBlur),
    },
    postsCount: userPosts.length,
    posts: userPosts,
  };
}
