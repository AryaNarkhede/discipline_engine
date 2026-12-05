import { describe, expect, it } from 'vitest';
import { classifyDomain } from '../src/shared/classifier.ts';
import { DEFAULT_DOMAIN_RULES } from '../src/shared/defaults.ts';

describe('domain classifier', () => {
  it('classifies default deep work, shallow, and distraction domains', () => {
    expect(classifyDomain('github.com', DEFAULT_DOMAIN_RULES)).toBe('deep_work');
    expect(classifyDomain('gist.github.com', DEFAULT_DOMAIN_RULES)).toBe('deep_work');
    expect(classifyDomain('old.reddit.com', DEFAULT_DOMAIN_RULES)).toBe('distraction');
    expect(classifyDomain('mail.google.com', DEFAULT_DOMAIN_RULES)).toBe('shallow');
  });

  it('prefers more specific subdomain rule over parent rule', () => {
    const custom = {
      ...DEFAULT_DOMAIN_RULES,
      'reddit.com': 'distraction' as const,
      'learn.reddit.com': 'deep_work' as const,
    };
    expect(classifyDomain('learn.reddit.com', custom)).toBe('deep_work');
    expect(classifyDomain('www.reddit.com', custom)).toBe('distraction');
  });
});
