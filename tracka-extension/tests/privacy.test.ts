import { describe, expect, it } from 'vitest';
import {
  domainMatches,
  extractDomain,
  redactDomainForTelemetry,
  redactSensitiveText,
  sanitizeUrlPath,
} from '../src/shared/privacy.ts';

describe('privacy redaction engine', () => {
  it('extracts normalized domain without www or paths', () => {
    expect(extractDomain('https://www.GitHub.com/user/repo?tab=repositories')).toBe('github.com');
    expect(extractDomain('https://m.youtube.com/shorts/abc123')).toBe('m.youtube.com');
    expect(extractDomain('chrome://extensions')).toBe('browser.internal');
  });

  it('matches subdomains cleanly', () => {
    expect(domainMatches('old.reddit.com', 'reddit.com')).toBe(true);
    expect(domainMatches('reddit.com', 'reddit.com')).toBe(true);
    expect(domainMatches('notreddit.com', 'reddit.com')).toBe(false);
  });

  it('redacts sensitive domains before telemetry emission', () => {
    expect(redactDomainForTelemetry('https://secure.chase.com/account/123')).toBe('sensitive.redacted');
    expect(redactDomainForTelemetry('chrome://settings')).toBe('internal.redacted');
    expect(redactDomainForTelemetry('https://github.com/org/repo')).toBe('github.com');
  });

  it('strips query parameters and tokens from URLs and text', () => {
    expect(sanitizeUrlPath('https://app.example.com/callback?access_token=secret123&code=xyz')).toBe(
      'https://app.example.com/callback',
    );
    expect(redactSensitiveText('GET /auth?token=abc123&user=test@example.com')).toBe(
      'GET /auth?token=[REDACTED]&user=[REDACTED]',
    );
  });
});
