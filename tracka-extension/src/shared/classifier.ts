import { DEFAULT_DOMAIN_RULES } from './defaults.ts';
import { domainMatches, normalizeDomain } from './privacy.ts';
import type { TelemetryCategory, YouTubeEvaluation } from './types.ts';

/**
 * Resolves the category for a domain using cached rules, preferring the most
 * specific subdomain match over parent domain matches.
 */
export function classifyDomain(
  domain: string,
  rules: Record<string, TelemetryCategory> = DEFAULT_DOMAIN_RULES,
  youtubeEvaluation?: YouTubeEvaluation,
): TelemetryCategory {
  const clean = normalizeDomain(domain);
  if (!clean || clean === 'internal.redacted' || clean === 'browser.internal') {
    return 'uncategorized';
  }

  if (domainMatches(clean, 'youtube.com') || domainMatches(clean, 'youtu.be')) {
    if (youtubeEvaluation) {
      return youtubeEvaluation.category;
    }
    return 'uncategorized';
  }

  // Exact match first
  if (rules[clean]) {
    return rules[clean];
  }

  // Longest suffix match (most specific rule wins)
  let bestRule = '';
  let bestCategory: TelemetryCategory | null = null;
  for (const [ruleDomain, category] of Object.entries(rules)) {
    if (domainMatches(clean, ruleDomain) && ruleDomain.length > bestRule.length) {
      bestRule = ruleDomain;
      bestCategory = category;
    }
  }

  return bestCategory ?? 'uncategorized';
}
