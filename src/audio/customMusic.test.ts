import { describe, expect, it } from 'vitest';
import { isDirectAudio, parseYouTube } from './customMusic';

describe('parseYouTube', () => {
  it('reads watch, short, shorts, embed and music links', () => {
    expect(parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({ videoId: 'dQw4w9WgXcQ' });
    expect(parseYouTube('https://youtu.be/dQw4w9WgXcQ?t=42')).toEqual({ videoId: 'dQw4w9WgXcQ' });
    expect(parseYouTube('youtube.com/shorts/dQw4w9WgXcQ')).toEqual({ videoId: 'dQw4w9WgXcQ' });
    expect(parseYouTube('https://www.youtube.com/embed/dQw4w9WgXcQ')).toEqual({ videoId: 'dQw4w9WgXcQ' });
    expect(parseYouTube('https://music.youtube.com/watch?v=dQw4w9WgXcQ&feature=share')).toEqual({ videoId: 'dQw4w9WgXcQ' });
    expect(parseYouTube('https://m.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({ videoId: 'dQw4w9WgXcQ' });
  });
  it('reads playlists, alone or with a video', () => {
    expect(parseYouTube('https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG')).toEqual({ list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' });
    expect(parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG')).toEqual({ videoId: 'dQw4w9WgXcQ', list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' });
  });
  it('rejects non-YouTube and malformed links', () => {
    expect(parseYouTube('https://example.com/song.mp3')).toBeNull();
    expect(parseYouTube('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseYouTube('https://www.youtube.com/channel/UC123')).toBeNull();
    expect(parseYouTube('')).toBeNull();
    expect(parseYouTube('not a url at all')).toBeNull();
  });
});

describe('isDirectAudio', () => {
  it('accepts http(s), blob and data audio URLs only', () => {
    expect(isDirectAudio('https://stream.example.org/radio')).toBe(true);
    expect(isDirectAudio('http://example.com/a.ogg')).toBe(true);
    expect(isDirectAudio('blob:http://localhost/abc')).toBe(true);
    expect(isDirectAudio('javascript:alert(1)')).toBe(false);
    expect(isDirectAudio('song.mp3')).toBe(false);
  });
});
