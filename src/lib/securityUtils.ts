const ALLOWED_CTA_HOSTS = new Set(['besidemall.com', 'www.besidemall.com']);

export const ALLOWED_VENDOR_PORTAL_STATUSES = ['active', 'warning'] as const;

export const NDPA_CONSENT_VERSION = 'NDPA-GAID-2026-v1';

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeBesideMallUrl(rawUrl?: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  try {
    const parsed = trimmed.startsWith('/')
      ? new URL(trimmed, 'https://besidemall.com')
      : new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_CTA_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  const a = aHex.trim().toLowerCase();
  const b = bHex.trim().toLowerCase();
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isValidSupabaseEnv(url?: string, key?: string): boolean {
  const cleanUrl = (url ?? '').trim();
  const cleanKey = (key ?? '').trim();
  if (!cleanUrl || !cleanKey) return false;
  if (cleanUrl.includes('YOUR_PROJECT_REF') || cleanKey.includes('YOUR_KEY_HERE')) {
    return false;
  }
  try {
    const parsed = new URL(cleanUrl);
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function shouldFailClosedPortal(isProd: boolean, configured: boolean): boolean {
  return isProd && !configured;
}
