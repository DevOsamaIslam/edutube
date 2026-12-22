import { YoutubeTranscript, YoutubeTranscriptError, YoutubeTranscriptTooManyRequestError, YoutubeTranscriptVideoUnavailableError, YoutubeTranscriptDisabledError, YoutubeTranscriptNotAvailableError, YoutubeTranscriptNotAvailableLanguageError, type TranscriptResponse } from 'youtube-transcript';
import { z } from 'zod';
import type { LanguageCode } from './PreferencesService';

export interface TranscriptEntry {
  text: string;
  duration: number;
  offset: number;
  lang?: string;
}

export interface TranscriptResult {
  videoId: string;
  entries: TranscriptEntry[];
  fullText: string;
  fetchedAt: number;
}

export const TranscriptEntrySchema = z.object({
  text: z.string(),
  duration: z.number(),
  offset: z.number(),
  lang: z.string().optional(),
});

export const TranscriptResultSchema = z.object({
  videoId: z.string(),
  entries: z.array(TranscriptEntrySchema),
  fullText: z.string(),
  fetchedAt: z.number(),
});

export class TranscriptService {
  private cache: Map<string, TranscriptResult> = new Map();
  private readonly CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

  /**
   * Extracts a YouTube video ID from a URL or returns the input if already an ID.
   */
  extractVideoId(videoIdOrUrl: string): string {
    const patterns = [
      /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
      /^([a-zA-Z0-9_-]{11})$/,
    ];
    for (const pattern of patterns) {
      const match = videoIdOrUrl.match(pattern);
      if (match) return match[1];
    }
    throw new Error(`Could not extract video ID from: ${videoIdOrUrl}`);
  }

  /**
   * Fetch transcript for a video, with caching and error handling.
   */
  async getTranscript(videoIdOrUrl: string, language: LanguageCode = 'en'): Promise<TranscriptResult> {
    const videoId = this.extractVideoId(videoIdOrUrl);
    const cacheKey = `${videoId}:${language}`;

    // Check cache, including the language so changing preference never returns
    // a transcript fetched in a different language.
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < this.CACHE_TTL_MS) {
      return cached;
    }

    try {
      const response: TranscriptResponse[] = await YoutubeTranscript.fetchTranscript(videoId, { lang: language });

      const entries: TranscriptEntry[] = response.map((r) => ({
        text: r.text,
        duration: r.duration,
        offset: r.offset,
        lang: r.lang,
      }));

      const fullText = entries.map((e) => e.text).join(' ');
      const result: TranscriptResult = {
        videoId,
        entries,
        fullText,
        fetchedAt: Date.now(),
      };

      // Validate with Zod
      TranscriptResultSchema.parse(result);

      this.cache.set(cacheKey, result);
      return result;
    } catch (error) {
       if (error instanceof Error && (error.message.includes('rate limit') || error.message.includes('exceeded'))) {
         throw new Error('YouTube transcript rate limit exceeded. Please try again later.');
       }
      if (error instanceof YoutubeTranscriptTooManyRequestError) {
        throw new Error('YouTube transcript rate limit exceeded. Please try again later.');
      }
      if (error instanceof YoutubeTranscriptVideoUnavailableError) {
        throw new Error(`Video ${videoId} is unavailable.`);
      }
      if (error instanceof YoutubeTranscriptDisabledError) {
        throw new Error(`Transcript is disabled for video ${videoId}.`);
      }
      if (error instanceof YoutubeTranscriptNotAvailableError) {
        throw new Error(`Transcript not available for video ${videoId}.`);
      }
      if (error instanceof YoutubeTranscriptNotAvailableLanguageError) {
        throw new Error(`Transcript not available in requested language for video ${videoId}.`);
      }
      if (error instanceof YoutubeTranscriptError) {
        throw new Error(`YouTube transcript error: ${error.message}`);
      }
      throw error;
    }
  }

  /**
   * Clear the transcript cache.
   */
  clearCache(): void {
    this.cache.clear();
  }
}

export const transcriptService = new TranscriptService();
export default transcriptService;
