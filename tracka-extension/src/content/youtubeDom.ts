import type { YouTubeContext, YouTubeEvaluation } from '../shared/types.ts';

const YT_STYLE_ID = 'tracka-yt-focus-style';
const YT_BADGE_ID = 'tracka-yt-edu-badge';

export function isYouTubeHost(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  return clean === 'youtube.com' || clean.endsWith('.youtube.com') || clean === 'youtu.be';
}

export function extractYouTubeContext(): YouTubeContext {
  const titleEl =
    document.querySelector('h1.ytd-watch-metadata yt-formatted-string') ??
    document.querySelector('h1.title yt-formatted-string') ??
    document.querySelector('meta[name="title"]');

  const titleText =
    titleEl?.textContent?.trim() ||
    titleEl?.getAttribute('content')?.trim() ||
    document.title.replace(/\s*-\s*YouTube$/i, '').trim();

  const channelEl =
    document.querySelector('ytd-watch-metadata #channel-name a') ??
    document.querySelector('#owner #channel-name a') ??
    document.querySelector('ytd-channel-name a') ??
    document.querySelector('link[itemprop="name"]');

  const channelName =
    channelEl?.textContent?.trim() ||
    channelEl?.getAttribute('content')?.trim() ||
    '';

  const descEl =
    document.querySelector('#description-inline-expander') ??
    document.querySelector('meta[name="description"]');

  const descriptionSnippet = (
    descEl?.textContent?.trim() ||
    descEl?.getAttribute('content')?.trim() ||
    ''
  ).slice(0, 350);

  return {
    url: window.location.href,
    pathname: window.location.pathname,
    title: titleText,
    channelName,
    descriptionSnippet,
  };
}

export function applyYouTubeFocusHygiene(enabled: boolean): void {
  const existing = document.getElementById(YT_STYLE_ID);
  if (!enabled) {
    existing?.remove();
    return;
  }

  if (existing) return;
  const style = document.createElement('style');
  style.id = YT_STYLE_ID;
  style.textContent = `
    /* Tracka Focus Hygiene: hide Shorts shelves & algorithmic sidebar rabbit holes */
    ytd-reel-shelf-renderer,
    ytd-rich-shelf-renderer[is-shorts],
    a[title="Shorts"],
    ytd-mini-guide-entry-renderer[aria-label="Shorts"],
    #secondary #related,
    ytd-watch-next-secondary-results-renderer {
      display: none !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
}

export function showYouTubeAllowBadge(evaluation: YouTubeEvaluation | null): void {
  const existing = document.getElementById(YT_BADGE_ID);
  if (!evaluation || evaluation.action !== 'allow' || evaluation.category !== 'deep_work') {
    existing?.remove();
    return;
  }

  if (existing) {
    const label = existing.querySelector('[data-tracka-yt-reason]');
    if (label) label.textContent = evaluation.reason;
    return;
  }

  const badge = document.createElement('div');
  badge.id = YT_BADGE_ID;
  badge.style.cssText = [
    'position: fixed',
    'bottom: 16px',
    'left: 16px',
    'z-index: 2147483000',
    'display: flex',
    'align-items: center',
    'gap: 8px',
    'padding: 8px 12px',
    'border-radius: 999px',
    'background: rgba(15, 23, 42, 0.9)',
    'border: 1px solid rgba(52, 211, 153, 0.45)',
    'color: #e2e8f0',
    'font-family: Inter, system-ui, -apple-system, sans-serif',
    'font-size: 12px',
    'font-weight: 500',
    'box-shadow: 0 8px 24px rgba(0,0,0,0.35)',
    'backdrop-filter: blur(8px)',
    'pointer-events: none',
  ].join(';');

  const dot = document.createElement('span');
  dot.style.cssText =
    'width:8px;height:8px;border-radius:50%;background:#34d399;display:inline-block;flex-shrink:0;';

  const text = document.createElement('span');
  text.setAttribute('data-tracka-yt-reason', 'true');
  text.textContent = `Deep Work Pass • ${evaluation.reason}`;

  badge.appendChild(dot);
  badge.appendChild(text);
  (document.body || document.documentElement).appendChild(badge);
}
