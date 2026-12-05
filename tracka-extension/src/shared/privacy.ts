import { DEFAULT_SENSITIVE_DOMAINS } from './defaults.ts';

const SENSITIVE_QUERY_KEYS = [
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'auth',
  'code',
  'secret',
  'password',
  'passwd',
  'pwd',
  'session',
  'sid',
  'jwt',
  'api_key',
  'apikey',
  'key',
  'signature',
  'sig',
  'email',
  'phone',
  'otp',
  'ssn',
];

const SENSITIVE_TEXT_PATTERNS: RegExp[] = [
  // Bearer / JWT tokens
  /Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi,
  /eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g,
  // Common API keys / tokens
  /\b(sk|pk|ghp|gho|glpat|AIza)[A-Za-z0-9_\-]{12,}\b/g,
  // Query parameter secrets
  new RegExp(
    `([?&](?:${SENSITIVE_QUERY_KEYS.join('|')})=)[^&#\\s]+`,
    'gi',
  ),
  // Email addresses
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
];

/**
 * Extracts a normalized, privacy-safe hostname from a URL (stripping protocol,
 * port, path, query params, auth info, and leading "www.").
 */
export function extractDomain(rawUrl: string): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (
    trimmed.startsWith('chrome://') ||
    trimmed.startsWith('chrome-extension://') ||
    trimmed.startsWith('about:') ||
    trimmed.startsWith('edge://')
  ) {
    return 'browser.internal';
  }

  try {
    const parsed = new URL(
      trimmed.includes('://') ? trimmed : `https://${trimmed}`,
    );
    return normalizeDomain(parsed.hostname);
  } catch {
    return '';
  }
}

export function normalizeDomain(hostname: string): string {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');
}

/**
 * Checks whether a domain matches a parent domain or exact domain
 * (e.g. "m.youtube.com" matches "youtube.com").
 */
export function domainMatches(domain: string, ruleDomain: string): boolean {
  const cleanDomain = normalizeDomain(domain);
  const cleanRule = normalizeDomain(ruleDomain);
  if (!cleanDomain || !cleanRule) return false;
  return cleanDomain === cleanRule || cleanDomain.endsWith(`.${cleanRule}`);
}

export function isSensitiveDomain(
  domain: string,
  customSensitiveDomains: string[] = DEFAULT_SENSITIVE_DOMAINS,
): boolean {
  const clean = normalizeDomain(domain);
  if (!clean || clean === 'browser.internal') return true;
  return customSensitiveDomains.some((sensitive) =>
    domainMatches(clean, sensitive),
  );
}

/**
 * Redacts a domain for telemetry emission when strict privacy or sensitive domain rules apply.
 */
export function redactDomainForTelemetry(
  rawUrlOrDomain: string,
  options: {
    privacyStrictMode?: boolean;
    customSensitiveDomains?: string[];
  } = {},
): string {
  const domain = rawUrlOrDomain.includes('://') || rawUrlOrDomain.includes('/')
    ? extractDomain(rawUrlOrDomain)
    : normalizeDomain(rawUrlOrDomain);

  if (!domain || domain === 'browser.internal') {
    return 'internal.redacted';
  }

  const sensitiveList =
    options.customSensitiveDomains ?? DEFAULT_SENSITIVE_DOMAINS;
  if (isSensitiveDomain(domain, sensitiveList)) {
    return 'sensitive.redacted';
  }

  return domain;
}

/**
 * Strips query strings, fragments, and sensitive tokens from any URL or string
 * so no secrets or PII ever leave the browser extension.
 */
export function sanitizeUrlPath(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${normalizeDomain(parsed.hostname)}${parsed.pathname}`;
  } catch {
    return redactSensitiveText(rawUrl);
  }
}

export function redactSensitiveText(input: string): string {
  let result = input;
  for (const pattern of SENSITIVE_TEXT_PATTERNS) {
    result = result.replace(pattern, (_match, prefix) => {
      if (typeof prefix === 'string' && prefix.length > 0) {
        return `${prefix}[REDACTED]`;
      }
      return '[REDACTED]';
    });
  }
  return result;
}
