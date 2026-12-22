import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { Overlay, getQuizFontScale } from './Overlay';
import { youtubeService, type YouTubeEvent, type YouTubeEventType } from '../services/YouTubeService';
import { generateQuizQuestions } from '../services/QuizGenerationService';
import { transcriptService } from '../services/TranscriptService';

vi.mock('../services/QuizGenerationService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/QuizGenerationService')>();
  return { ...actual, generateQuizQuestions: vi.fn() };
});

vi.mock('../services/TranscriptService', () => ({
  transcriptService: { getTranscript: vi.fn() },
}));

const mockGenerate = generateQuizQuestions as ReturnType<typeof vi.fn>;
const mockGetTranscript = transcriptService.getTranscript as ReturnType<typeof vi.fn>;

const quizResult = {
  metadata: { title: 'Prefetched quiz', summary: 'Ready', language: 'en', questionCount: 1 },
  questions: [{
    id: 'q-vid-1',
    type: 'multiple_choice' as const,
    text: 'Prefetched question',
    options: ['Yes', 'No'],
    correctIndex: 0,
    evidence: 'Transcript evidence',
    timestamp: Date.now(),
  }],
};

function playbackEvent(type: YouTubeEventType, currentTime: number, duration = 100): YouTubeEvent {
  return { type, videoId: 'vid', currentTime, duration, timestamp: Date.now() };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGenerate.mockReset();
  mockGenerate.mockResolvedValue(quizResult);
  mockGetTranscript.mockReset();
  mockGetTranscript.mockResolvedValue({
    videoId: 'vid', entries: [], fullText: 'A transcript for prefetching', fetchedAt: Date.now(),
  });
  document.body.innerHTML = '<div class="html5-video-player"></div>';
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  youtubeService.removeAllListeners();
  vi.unstubAllGlobals();
});

describe('Overlay quiz prefetch and player bounds', () => {
  it('prefetches at 20 seconds remaining and reuses the result at ended', async () => {
    render(<Overlay />);

    await act(async () => {
      youtubeService.emit('timeupdate', playbackEvent('timeupdate', 79));
    });
    expect(mockGenerate).not.toHaveBeenCalled();

    await act(async () => {
      youtubeService.emit('timeupdate', playbackEvent('timeupdate', 80));
    });
    await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => {
      youtubeService.emit('timeupdate', playbackEvent('timeupdate', 90));
    });
    expect(mockGenerate).toHaveBeenCalledTimes(1);

    await act(async () => {
      youtubeService.emit('ended', playbackEvent('ended', 100));
    });
    expect(await screen.findByText('Prefetched question')).toBeInTheDocument();
    expect(mockGenerate).toHaveBeenCalledTimes(1);
  });

  it('scales text when the player grows in theatre mode', async () => {
    let notifyResize: (() => void) | undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notifyResize = callback; }
      observe() {}
      disconnect() {}
    });

    const player = document.querySelector('.html5-video-player') as HTMLElement;
    let width = 960;
    let height = 540;
    player.getBoundingClientRect = () => ({ width, height }) as DOMRect;
    render(<Overlay />);
    await act(async () => {
      youtubeService.emit('ended', playbackEvent('ended', 100));
    });
    const option = await screen.findByRole('button', { name: 'Yes' });
    expect(option).toHaveStyle({ fontSize: '17.1px' });

    width = 1920;
    height = 1080;
    await act(async () => {
      notifyResize?.();
    });
    expect(option).toHaveStyle({ fontSize: '34.2px' });
    expect(getQuizFontScale(480, 270)).toBe(0.8);
    expect(getQuizFontScale(1920, 1080)).toBe(2);
  });

  it('portals a full-size dialog into the video player', async () => {
    const player = document.querySelector('.html5-video-player') as HTMLElement;
    render(<Overlay />);
    await act(async () => {
      youtubeService.emit('ended', playbackEvent('ended', 100));
    });
    await screen.findByText('Prefetched question');

    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement).toBe(player);
    expect(player).toHaveStyle({ position: 'relative' });
    expect(dialog).toHaveStyle({ width: '100%', height: '100%' });
    expect(dialog.querySelector('.MuiPaper-root')).toHaveStyle({
      width: '100%', height: '100%', maxWidth: 'none',
    });
  });
});
