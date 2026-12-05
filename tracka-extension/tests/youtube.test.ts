import { describe, expect, it } from 'vitest';
import { DEFAULT_YOUTUBE_FILTER } from '../src/shared/defaults.ts';
import { evaluateYouTubeContext } from '../src/shared/youtube.ts';

describe('context-aware YouTube filter', () => {
  it('intercepts YouTube Shorts immediately', () => {
    const res = evaluateYouTubeContext(
      {
        url: 'https://www.youtube.com/shorts/abc123',
        pathname: '/shorts/abc123',
      },
      DEFAULT_YOUTUBE_FILTER,
    );
    expect(res.action).toBe('intercept');
    expect(res.isShorts).toBe(true);
    expect(res.category).toBe('distraction');
  });

  it('intercepts algorithmic Home feed', () => {
    const res = evaluateYouTubeContext(
      {
        url: 'https://www.youtube.com/',
        pathname: '/',
      },
      DEFAULT_YOUTUBE_FILTER,
    );
    expect(res.action).toBe('intercept');
    expect(res.isHomeFeed).toBe(true);
  });

  it('allows search results page so students can search for lectures', () => {
    const res = evaluateYouTubeContext(
      {
        url: 'https://www.youtube.com/results?search_query=operating+systems+mit',
        pathname: '/results',
      },
      DEFAULT_YOUTUBE_FILTER,
    );
    expect(res.action).toBe('allow');
  });

  it('allows educational channels and lecture titles as deep_work', () => {
    const res = evaluateYouTubeContext(
      {
        url: 'https://www.youtube.com/watch?v=123',
        pathname: '/watch',
        title: 'MIT 6.828 Operating Systems Engineering Lecture 3',
        channelName: 'MIT OpenCourseWare',
      },
      DEFAULT_YOUTUBE_FILTER,
    );
    expect(res.action).toBe('allow');
    expect(res.category).toBe('deep_work');
  });

  it('intercepts entertainment/reaction videos on /watch', () => {
    const res = evaluateYouTubeContext(
      {
        url: 'https://www.youtube.com/watch?v=999',
        pathname: '/watch',
        title: 'Try Not To Laugh Memes Compilation #42',
        channelName: 'Random Clips',
      },
      DEFAULT_YOUTUBE_FILTER,
    );
    expect(res.action).toBe('intercept');
    expect(res.category).toBe('distraction');
  });
});
