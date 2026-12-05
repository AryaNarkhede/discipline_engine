import { DEFAULT_YOUTUBE_FILTER } from './defaults.ts';
import type {
  YouTubeContext,
  YouTubeEvaluation,
  YouTubeFilterConfig,
} from './types.ts';

function containsKeyword(haystack: string, keywords: string[]): string | null {
  const normalized = haystack.toLowerCase();
  for (const kw of keywords) {
    const clean = kw.trim().toLowerCase();
    if (!clean) continue;
    // Match whole word/phrase when short, or substring for multi-word phrases
    if (clean.length <= 4) {
      const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}\\b`, 'i');
      if (regex.test(normalized)) return clean;
    } else if (normalized.includes(clean)) {
      return clean;
    }
  }
  return null;
}

/**
 * Context-aware YouTube classifier:
 * - Intercepts /shorts/* immediately when blockShorts is enabled
 * - Intercepts algorithmic Home / Trending feeds when blockHomeFeed is enabled
 * - Allows search results (/results) so students can search for lectures
 * - Evaluates /watch pages by channel allowlist, educational keywords, and distraction signals
 */
export function evaluateYouTubeContext(
  ctx: YouTubeContext,
  config: YouTubeFilterConfig = DEFAULT_YOUTUBE_FILTER,
): YouTubeEvaluation {
  const path = (ctx.pathname || '/').toLowerCase();
  const title = (ctx.title ?? '').replace(/\s*-\s*YouTube$/i, '').trim();
  const channel = (ctx.channelName ?? '').trim();
  const desc = (ctx.descriptionSnippet ?? '').trim();

  if (path.startsWith('/shorts')) {
    return {
      action: config.blockShorts ? 'intercept' : 'neutral',
      category: 'distraction',
      reason: 'YouTube Shorts detected',
      isShorts: true,
      isHomeFeed: false,
      videoTitle: title || undefined,
      channelName: channel || undefined,
    };
  }

  if (
    path === '/' ||
    path === '' ||
    path.startsWith('/feed/trending') ||
    path.startsWith('/feed/explore') ||
    path.startsWith('/gaming')
  ) {
    return {
      action: config.blockHomeFeed ? 'intercept' : 'neutral',
      category: 'distraction',
      reason: 'Algorithmic YouTube feed intercepted (search directly for lectures)',
      isShorts: false,
      isHomeFeed: true,
    };
  }

  if (path.startsWith('/results') || path.startsWith('/feed/courses')) {
    return {
      action: 'allow',
      category: 'shallow',
      reason: 'YouTube search / courses page allowed',
      isShorts: false,
      isHomeFeed: false,
    };
  }

  if (path.startsWith('/watch') || path.startsWith('/playlist')) {
    const channelLower = channel.toLowerCase();
    const matchedChannel = config.allowlistedChannels.find((allowed) => {
      const clean = allowed.trim().toLowerCase();
      return clean.length > 0 && channelLower.includes(clean);
    });

    if (config.allowEducational && matchedChannel) {
      return {
        action: 'allow',
        category: 'deep_work',
        reason: `Educational channel allowlisted: ${channel}`,
        isShorts: false,
        isHomeFeed: false,
        videoTitle: title || undefined,
        channelName: channel || undefined,
      };
    }

    const combinedText = `${title} ${channel} ${desc} ${ctx.categoryBadge ?? ''}`;
    const matchedEdu = containsKeyword(
      combinedText,
      config.educationalKeywords,
    );
    const matchedDistraction = containsKeyword(
      `${title} ${channel}`,
      config.distractionKeywords,
    );

    if (config.allowEducational && matchedEdu && !matchedDistraction) {
      return {
        action: 'allow',
        category: 'deep_work',
        reason: `Educational topic detected ("${matchedEdu}")`,
        isShorts: false,
        isHomeFeed: false,
        videoTitle: title || undefined,
        channelName: channel || undefined,
      };
    }

    if (matchedDistraction) {
      return {
        action: 'intercept',
        category: 'distraction',
        reason: `Entertainment/distraction signal ("${matchedDistraction}")`,
        isShorts: false,
        isHomeFeed: false,
        videoTitle: title || undefined,
        channelName: channel || undefined,
      };
    }

    // If educational keyword appears even alongside ambiguous words
    if (config.allowEducational && matchedEdu) {
      return {
        action: 'allow',
        category: 'deep_work',
        reason: `Educational keyword matched ("${matchedEdu}")`,
        isShorts: false,
        isHomeFeed: false,
        videoTitle: title || undefined,
        channelName: channel || undefined,
      };
    }

    return {
      action: 'neutral',
      category: 'uncategorized',
      reason: title
        ? 'Unclassified YouTube video'
        : 'Waiting for YouTube video metadata',
      isShorts: false,
      isHomeFeed: false,
      videoTitle: title || undefined,
      channelName: channel || undefined,
    };
  }

  return {
    action: 'neutral',
    category: 'uncategorized',
    reason: 'YouTube page',
    isShorts: false,
    isHomeFeed: false,
  };
}
