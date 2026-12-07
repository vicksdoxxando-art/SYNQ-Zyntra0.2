import DOMPurify from 'dompurify';

const DANGEROUS_PROTOCOLS_RE = /^(?:javascript|vbscript|data|file|blob|about):/i;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\uFEFF]/g;

const PRIVATE_OR_LOCAL_HOST_RE =
  /^(?:localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2}|\[::1\]|::1|.*\.local)$/i;

/**
 * Strips any HTML tags, script payloads, and dangerous control characters while preserving
 * accents, emojis, and line breaks for normal social text.
 */
export function sanitizeTextInput(raw: unknown, maxLen = 2000): string {
  const str = String(raw ?? '').replace(CONTROL_CHARS_RE, '');
  const stripped = DOMPurify.sanitize(str, {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: [],
    KEEP_CONTENT: true,
  });
  const cleaned = stripped
    .replace(/<\s*\/?\s*(?:script|iframe|object|embed|svg|style|link|meta)[^>]*>/gi, '')
    .replace(/(?:javascript|vbscript|data:text\/html)\s*:/gi, '');
  if (maxLen > 0 && cleaned.length > maxLen) {
    return cleaned.slice(0, maxLen);
  }
  return cleaned;
}

/**
 * Single-line text sanitizer (names, handles, titles, search inputs).
 */
export function sanitizeSingleLineInput(raw: unknown, maxLen = 160): string {
  return sanitizeTextInput(raw, maxLen).replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Idempotent render-time sanitizer before displaying untrusted user strings in JSX.
 */
export function sanitizeRenderText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return sanitizeTextInput(String(raw), 5000);
}

/**
 * Strict validator for user-added Cinema addons / manifest.json / stream URLs.
 * Rejects javascript:, data:, file:, vbscript:, blob:, http:, and local/private network hosts.
 * Allows exclusively valid https:// URLs.
 */
export function sanitizeStrictHttpsAddonUrl(raw: string): string | null {
  let trimmed = String(raw || '').replace(CONTROL_CHARS_RE, '').trim();
  if (!trimmed || trimmed.length > 8192) return null;
  if (/\s/.test(trimmed)) return null;
  if (/^stremio:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed.slice('stremio://'.length)}`;
  }
  if (DANGEROUS_PROTOCOLS_RE.test(trimmed)) return null;
  if (/^http:\/\//i.test(trimmed)) return null;

  const candidate = /^https:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    if (PRIVATE_OR_LOCAL_HOST_RE.test(parsed.hostname)) return null;
    if (parsed.username || parsed.password) return null;
    // Preserve original encoded tokens and pipe separators untouched
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Validates external https media URLs returned by a user's local addon manifest.
 */
export function sanitizeStrictHttpsStreamUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.replace(CONTROL_CHARS_RE, '').trim().replace(/ /g, '%20');
  if (!trimmed || trimmed.length > 8192) return null;
  if (/[\t\r\n]/.test(trimmed)) return null;
  if (DANGEROUS_PROTOCOLS_RE.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    if (PRIVATE_OR_LOCAL_HOST_RE.test(parsed.hostname)) return null;
    if (parsed.username || parsed.password) return null;
    return trimmed;
  } catch {
    return null;
  }
}
