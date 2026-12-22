import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TranscriptService, TranscriptEntrySchema, TranscriptResultSchema } from './TranscriptService';

vi.mock('youtube-transcript', () => ({
  YoutubeTranscript: {
    fetchTranscript: vi.fn(),
  },
  YoutubeTranscriptError: class extends Error {},
  YoutubeTranscriptTooManyRequestError: class extends Error {},
  YoutubeTranscriptVideoUnavailableError: class extends Error {},
  YoutubeTranscriptDisabledError: class extends Error {},
  YoutubeTranscriptNotAvailableError: class extends Error {},
  YoutubeTranscriptNotAvailableLanguageError: class extends Error {},
}));

import { YoutubeTranscript } from 'youtube-transcript';

const mockFetchTranscript = YoutubeTranscript.fetchTranscript as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  mockFetchTranscript.mockReset();
});

describe('TranscriptService', () => {
  it('should extract video ID from a YouTube URL', () => {
    const service = new TranscriptService();
    const id = service.extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(id).toBe('dQw4w9WgXcQ');
  });

  it('should extract video ID from a youtu.be URL', () => {
    const service = new TranscriptService();
    const id = service.extractVideoId('https://youtu.be/dQw4w9WgXcQ');
    expect(id).toBe('dQw4w9WgXcQ');
  });

  it('should extract video ID from an embed URL', () => {
    const service = new TranscriptService();
    const id = service.extractVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(id).toBe('dQw4w9WgXcQ');
  });

  it('should throw for invalid input', () => {
    const service = new TranscriptService();
    expect(() => service.extractVideoId('not-a-url')).toThrow('Could not extract video ID');
  });

  it('should return cached transcript if within TTL', async () => {
    const service = new TranscriptService();
    mockFetchTranscript.mockResolvedValue([
      { text: 'Hello world', duration: 5, offset: 0, lang: 'en' },
    ]);

    const result1 = await service.getTranscript('dQw4w9WgXcQ');
    expect(result1.videoId).toBe('dQw4w9WgXcQ');
    expect(mockFetchTranscript).toHaveBeenCalledTimes(1);

    // Second call should use cache
    const result2 = await service.getTranscript('dQw4w9WgXcQ');
    expect(mockFetchTranscript).toHaveBeenCalledTimes(1);
    expect(result2).toBe(result1);
  });

  it('should validate transcript entries with Zod', () => {
    const entry = TranscriptEntrySchema.parse({
      text: 'Hello',
      duration: 5,
      offset: 0,
    });
    expect(entry.text).toBe('Hello');
  });

  it('should reject invalid transcript entry', () => {
    expect(() => TranscriptEntrySchema.parse({
      text: 123,
      duration: 'five',
      offset: 0,
    })).toThrow();
  });

  it('should handle rate limit errors', async () => {
    const service = new TranscriptService();
    const err = new Error('YouTube transcript rate limit exceeded. Please try again later.');
    mockFetchTranscript.mockRejectedValue(err);

    await expect(service.getTranscript('dQw4w9WgXcQ')).rejects.toThrow('rate limit');
  });

  it('should fetch and cache each quiz language separately', async () => {
    mockFetchTranscript.mockResolvedValue([
      { text: 'Hola', duration: 5, offset: 0, lang: 'es' },
    ]);
    const service = new TranscriptService();

    await service.getTranscript('dQw4w9WgXcQ', 'es');
    await service.getTranscript('dQw4w9WgXcQ', 'es');
    await service.getTranscript('dQw4w9WgXcQ', 'fr');

    expect(mockFetchTranscript).toHaveBeenCalledTimes(2);
    expect(mockFetchTranscript).toHaveBeenNthCalledWith(1, 'dQw4w9WgXcQ', { lang: 'es' });
    expect(mockFetchTranscript).toHaveBeenNthCalledWith(2, 'dQw4w9WgXcQ', { lang: 'fr' });
  });

  it('should clear cache', async () => {
    const service = new TranscriptService();
    mockFetchTranscript.mockResolvedValue([
      { text: 'Test', duration: 1, offset: 0, lang: 'en' },
    ]);

    await service.getTranscript('dQw4w9WgXcQ');
    service.clearCache();

    // After clear, should fetch again
    await service.getTranscript('dQw4w9WgXcQ');
    expect(mockFetchTranscript).toHaveBeenCalledTimes(2);
  });
});
