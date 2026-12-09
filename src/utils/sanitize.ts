import DOMPurify from 'dompurify';

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\uFEFF]/g;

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
