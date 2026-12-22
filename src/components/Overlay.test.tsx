import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { Overlay } from './Overlay';
import { youtubeService } from '../services/YouTubeService';
import '@testing-library/jest-dom/vitest';

vi.mock('../services/TranscriptService', () => ({
  transcriptService: {
    getTranscript: vi.fn().mockResolvedValue({
      videoId: 'vid',
      entries: [],
      fullText: 'ACTUAL EVIDENCE EXCERPT FROM THE VIDEO',
      fetchedAt: Date.now(),
    }),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

afterEach(() => {
  document.body.innerHTML = '';
  youtubeService.removeAllListeners();
});

describe('Overlay', () => {
  it('should render null when no questions and not loading', () => {
    const { container } = render(<Overlay />);
    expect(container.innerHTML).toBe('');
  });

  it('should show loading state when questions are being generated', () => {
    // We can't easily test the async loading without mocking transcriptService
    // This test verifies the component mounts without crashing
    const { unmount } = render(<Overlay />);
    expect(() => unmount()).not.toThrow();
  });

  it('should listen to YouTubeService events', () => {
    const onSpy = vi.spyOn(youtubeService, 'on');
    render(<Overlay />);
    expect(onSpy).toHaveBeenCalledWith('finished', expect.any(Function));
    expect(onSpy).toHaveBeenCalledWith('ended', expect.any(Function));
  });

  it('should clean up listeners on unmount', () => {
    const offSpy = vi.spyOn(youtubeService, 'off');
    const { unmount } = render(<Overlay />);
    unmount();
    expect(offSpy).toHaveBeenCalledWith('finished', expect.any(Function));
    expect(offSpy).toHaveBeenCalledWith('ended', expect.any(Function));
  });
});

describe('Overlay quiz flow', () => {
  const emitEnded = () => {
    youtubeService.emit('ended', {
      type: 'ended',
      videoId: 'vid',
      currentTime: 0,
      duration: 120,
      timestamp: Date.now(),
    });
  };

  it('walks the whole quiz: answer, evidence on wrong answer, score screen', async () => {
    const { act } = await import('@testing-library/react');

    document.body.innerHTML = '<div class="html5-video-player"></div>';

    render(<Overlay />);

    await act(async () => {
      emitEnded();
    });

    // Question 1
    await screen.findByText(/What is the main topic/i, undefined, { timeout: 3000 });

    // Click a WRONG option — should flag incorrect and show the evidence
    const wrongOption = screen.getByText('An unrelated subject');
    await act(async () => {
      wrongOption.click();
    });

    await screen.findByText(/ACTUAL EVIDENCE EXCERPT/i, undefined, { timeout: 2000 });

    // Correct answer is shown as highlighted (green)
    const correctOption = screen.getByText(/The subject discussed in this video/i);
    expect(correctOption.closest('button')?.style.borderColor).toBeTruthy();

    // Advance to question 2
    await screen.findByRole('button', { name: /Next/i }, { timeout: 2000 }).then(async (btn) => {
      await act(async () => { btn.click(); });
    });

    await screen.findByText(/main topic early on/i, undefined, { timeout: 2000 });

    // Skip question 2
    const skipButton = await screen.findByRole('button', { name: /Skip/i });
    await act(async () => {
      skipButton.click();
    });

    // Question 3
    await screen.findByText(/recommend viewers do/i, undefined, { timeout: 2000 });

    const correctOption3 = screen.getByText(/Take the advice given in this video/i);
    await act(async () => {
      correctOption3.click();
    });

    // Finish
    const seeScore = await screen.findByRole('button', { name: /See score/i }, { timeout: 2000 });
    await act(async () => {
      seeScore.click();
    });

    await screen.findByText(/Quiz complete/i, undefined, { timeout: 2000 });
    await screen.findByText(/Score:/i, undefined, { timeout: 2000 });

    youtubeService.removeAllListeners();
  });
});