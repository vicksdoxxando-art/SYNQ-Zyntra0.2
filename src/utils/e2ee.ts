// End-to-End Encryption (E2EE) utility using native Web Crypto API (window.crypto.subtle)
// - Key exchange: ECDH (P-256)
// - Symmetric cipher: AES-GCM (256-bit, 12-byte random IV)
// - Private key stored locally (IndexedDB + localStorage fallback); public key stored on Supabase profile

const E2EE_PREFIX = 'SYNQ_E2EE_V1:';
const IDB_NAME = 'synq_e2ee_keystore';
const IDB_STORE = 'keys';
const LS_PRIV_PREFIX = 'synq_e2ee_priv_v1_';
const LS_PUB_PREFIX = 'synq_e2ee_pub_v1_';

interface StoredKeyRecord {
  userId: string;
  privateJwk: JsonWebKey;
  publicKey: string;
  createdAt: number;
}

const derivedAesCache = new Map<string, Promise<CryptoKey | null>>();
const userKeyLoadCache = new Map<string, Promise<StoredKeyRecord | null>>();

function hasWebCrypto(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto?.subtle);
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function openKeyDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'userId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readKeyFromIdb(userId: string): Promise<StoredKeyRecord | null> {
  const db = await openKeyDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(userId);
      req.onsuccess = () => {
        db.close();
        const rec = req.result as StoredKeyRecord | undefined;
        resolve(rec && rec.privateJwk && rec.publicKey ? rec : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeKeyToIdb(rec: StoredKeyRecord): Promise<void> {
  const db = await openKeyDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(rec);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

function readKeyFromLocalStorage(userId: string): StoredKeyRecord | null {
  try {
    const rawPriv = localStorage.getItem(`${LS_PRIV_PREFIX}${userId}`);
    const rawPub = localStorage.getItem(`${LS_PUB_PREFIX}${userId}`);
    if (!rawPriv || !rawPub) return null;
    const privateJwk = JSON.parse(rawPriv) as JsonWebKey;
    if (!privateJwk || typeof privateJwk !== 'object') return null;
    return {
      userId,
      privateJwk,
      publicKey: rawPub,
      createdAt: Date.now(),
    };
  } catch {
    return null;
  }
}

function writeKeyToLocalStorage(rec: StoredKeyRecord): void {
  try {
    localStorage.setItem(`${LS_PRIV_PREFIX}${rec.userId}`, JSON.stringify(rec.privateJwk));
    localStorage.setItem(`${LS_PUB_PREFIX}${rec.userId}`, rec.publicKey);
  } catch {
    // ignore storage quota errors
  }
}

async function loadOrGenerateRecord(userId: string): Promise<StoredKeyRecord | null> {
  if (!userId || !hasWebCrypto()) return null;

  const fromIdb = await readKeyFromIdb(userId);
  if (fromIdb) {
    writeKeyToLocalStorage(fromIdb);
    return fromIdb;
  }

  const fromLs = readKeyFromLocalStorage(userId);
  if (fromLs) {
    await writeKeyToIdb(fromLs);
    return fromLs;
  }

  try {
    const keyPair = await window.crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey', 'deriveBits']
    );
    const [privateJwk, publicJwk] = await Promise.all([
      window.crypto.subtle.exportKey('jwk', keyPair.privateKey),
      window.crypto.subtle.exportKey('jwk', keyPair.publicKey),
    ]);
    const publicKey = JSON.stringify({
      kty: publicJwk.kty,
      crv: publicJwk.crv,
      x: publicJwk.x,
      y: publicJwk.y,
      ext: true,
    });
    const record: StoredKeyRecord = {
      userId,
      privateJwk,
      publicKey,
      createdAt: Date.now(),
    };
    writeKeyToLocalStorage(record);
    await writeKeyToIdb(record);
    return record;
  } catch {
    return null;
  }
}

export async function ensureUserE2eeKeyPair(
  userId: string
): Promise<{ publicKey: string } | null> {
  if (!userId || !hasWebCrypto()) return null;
  let pending = userKeyLoadCache.get(userId);
  if (!pending) {
    pending = loadOrGenerateRecord(userId);
    userKeyLoadCache.set(userId, pending);
  }
  const rec = await pending;
  if (!rec) {
    userKeyLoadCache.delete(userId);
    return null;
  }
  return { publicKey: rec.publicKey };
}

export function getCachedLocalPublicKey(userId: string): string | null {
  try {
    return localStorage.getItem(`${LS_PUB_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

async function deriveSharedAesKey(
  myUserId: string,
  peerPublicKeyStr: string
): Promise<CryptoKey | null> {
  if (!myUserId || !peerPublicKeyStr || !hasWebCrypto()) return null;
  const cacheKey = `${myUserId}::${peerPublicKeyStr}`;
  const cached = derivedAesCache.get(cacheKey);
  if (cached) return cached;

  const task = (async (): Promise<CryptoKey | null> => {
    try {
      let recPromise = userKeyLoadCache.get(myUserId);
      if (!recPromise) {
        recPromise = loadOrGenerateRecord(myUserId);
        userKeyLoadCache.set(myUserId, recPromise);
      }
      const myRecord = await recPromise;
      if (!myRecord) return null;

      const peerJwk = JSON.parse(peerPublicKeyStr) as JsonWebKey;
      if (!peerJwk || peerJwk.kty !== 'EC' || peerJwk.crv !== 'P-256') {
        return null;
      }

      const [myPrivateKey, peerPublicKey] = await Promise.all([
        window.crypto.subtle.importKey(
          'jwk',
          myRecord.privateJwk,
          { name: 'ECDH', namedCurve: 'P-256' },
          false,
          ['deriveKey']
        ),
        window.crypto.subtle.importKey(
          'jwk',
          peerJwk,
          { name: 'ECDH', namedCurve: 'P-256' },
          false,
          []
        ),
      ]);

      return await window.crypto.subtle.deriveKey(
        { name: 'ECDH', public: peerPublicKey },
        myPrivateKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    } catch {
      derivedAesCache.delete(cacheKey);
      return null;
    }
  })();

  derivedAesCache.set(cacheKey, task);
  return task;
}

export function isE2eeCiphertext(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.startsWith(E2EE_PREFIX);
}

export async function encryptMessageText(
  myUserId: string,
  peerPublicKey: string | undefined,
  plaintext: string
): Promise<{ payloadText: string; encrypted: boolean }> {
  if (!plaintext || !plaintext.trim()) {
    return { payloadText: plaintext, encrypted: false };
  }
  if (!peerPublicKey || !hasWebCrypto()) {
    return { payloadText: plaintext, encrypted: false };
  }

  try {
    const aesKey = await deriveSharedAesKey(myUserId, peerPublicKey);
    if (!aesKey) return { payloadText: plaintext, encrypted: false };

    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      encoded
    );
    const envelope = {
      v: 1,
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuf)),
    };
    return {
      payloadText: `${E2EE_PREFIX}${JSON.stringify(envelope)}`,
      encrypted: true,
    };
  } catch {
    return { payloadText: plaintext, encrypted: false };
  }
}

export async function decryptMessageText(
  myUserId: string,
  peerPublicKey: string | undefined,
  storedText: string
): Promise<{ text: string; encrypted: boolean; decrypted: boolean }> {
  if (!storedText || !isE2eeCiphertext(storedText)) {
    return { text: storedText || '', encrypted: false, decrypted: true };
  }

  if (!myUserId || !peerPublicKey || !hasWebCrypto()) {
    return {
      text: '🔒 Mensagem protegida por criptografia E2EE',
      encrypted: true,
      decrypted: false,
    };
  }

  try {
    const rawJson = storedText.slice(E2EE_PREFIX.length);
    const parsed = JSON.parse(rawJson) as { v?: number; iv?: string; ct?: string };
    if (!parsed?.iv || !parsed?.ct) {
      return {
        text: '🔒 Mensagem protegida por criptografia E2EE',
        encrypted: true,
        decrypted: false,
      };
    }

    const aesKey = await deriveSharedAesKey(myUserId, peerPublicKey);
    if (!aesKey) {
      return {
        text: '🔒 Mensagem protegida por criptografia E2EE',
        encrypted: true,
        decrypted: false,
      };
    }

    const ivBytes = base64ToBytes(parsed.iv);
    const ctBytes = base64ToBytes(parsed.ct);
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(ivBytes) },
      aesKey,
      new Uint8Array(ctBytes)
    );
    return {
      text: new TextDecoder().decode(plainBuf),
      encrypted: true,
      decrypted: true,
    };
  } catch {
    return {
      text: '🔒 Mensagem criptografada (chave de outra sessão)',
      encrypted: true,
      decrypted: false,
    };
  }
}

function normalizePublicKeyJwk(rawKey: string | undefined | null): string | null {
  if (!rawKey) return null;
  try {
    const parsed = JSON.parse(rawKey) as JsonWebKey;
    if (!parsed || parsed.kty !== 'EC' || parsed.crv !== 'P-256' || !parsed.x || !parsed.y) {
      return null;
    }
    return `${parsed.kty}:${parsed.crv}:${parsed.x}:${parsed.y}`;
  } catch {
    return null;
  }
}

export async function computeConversationFingerprint(
  myUserId: string,
  peerPublicKey: string | undefined
): Promise<string | null> {
  if (!myUserId || !peerPublicKey || !hasWebCrypto()) return null;
  const mine = await ensureUserE2eeKeyPair(myUserId);
  const myNorm = normalizePublicKeyJwk(mine?.publicKey);
  const peerNorm = normalizePublicKeyJwk(peerPublicKey);
  if (!myNorm || !peerNorm) return null;

  try {
    const canonical = [myNorm, peerNorm].sort().join('||synq-e2ee-v1||');
    const digest = await window.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(canonical)
    );
    const bytes = new Uint8Array(digest);
    // Format into 12 groups of 5 numeric digits (60 digits Signal-style safety number)
    const groups: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const b0 = bytes[(i * 2) % bytes.length];
      const b1 = bytes[(i * 2 + 1) % bytes.length];
      const b2 = bytes[(i * 2 + 2) % bytes.length];
      const val = ((b0 << 16) | (b1 << 8) | b2) % 100000;
      groups.push(String(val).padStart(5, '0'));
    }
    return groups.join(' ');
  } catch {
    return null;
  }
}

const LS_VERIFIED_FINGERPRINTS = 'synq_e2ee_verified_fp_v1';

export function isPeerFingerprintVerified(chatId: string, fingerprint: string | null): boolean {
  if (!chatId || !fingerprint) return false;
  try {
    const raw = localStorage.getItem(LS_VERIFIED_FINGERPRINTS);
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[chatId] === fingerprint;
  } catch {
    return false;
  }
}

export function setPeerFingerprintVerified(
  chatId: string,
  fingerprint: string | null,
  verified: boolean
): void {
  if (!chatId) return;
  try {
    const raw = localStorage.getItem(LS_VERIFIED_FINGERPRINTS);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (verified && fingerprint) {
      map[chatId] = fingerprint;
    } else {
      delete map[chatId];
    }
    localStorage.setItem(LS_VERIFIED_FINGERPRINTS, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}
