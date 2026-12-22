import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
import { youtubeService } from '../services/YouTubeService';
import { requestBackendQuiz } from '../services/BackendService';
import '@testing-library/jest-dom/vitest';

vi.mock('../services/TranscriptService', () => ({
  transcriptService: {
    getTranscript: vi.fn().mockResolvedValue({
      videoId: 'vid',
      entries: [],
      fullText: 'Transcript used by the AI',
      fetchedAt: Date.now(),
    }),
  },
}));

vi.mock('../services/BackendService', () => ({ requestBackendQuiz: vi.fn() }));

const mockRequest = requestBackendQuiz as ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({
    metadata: {
      title: 'AI quiz title',
      summary: 'AI quiz summary',
      language: 'en',
      questionCount: 3,
    },
    questions: [
      {
        type: 'multiple_choice',
        prompt: 'AI question one?',
        options: ['AI option A', 'AI option B'],
        correctAnswer: 'AI option A',
        info: 'AI info one',
      },
      {
        type: 'true_false',
        prompt: 'AI question two?',
        options: ['True', 'False'],
        correctAnswer: 'True',
        info: 'AI info two',
      },
      {
        type: 'multiple_choice',
        prompt: 'AI question three?',
        options: ['AI option C', 'AI option D'],
        correctAnswer: 'AI option D',
        info: 'AI info three',
      },
    ],
  });
  document.body.innerHTML = '<div class="html5-video-player"></div>';
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  youtubeService.removeAllListeners();
});

describe('Overlay AI response integration', () => {
  it('renders the questions returned by the AI', async () => {
    render(<Overlay />);
    await act(async () => {
      youtubeService.emit('ended', {
        type: 'ended',
        videoId: 'vid',
        currentTime: 0,
        duration: 120,
        timestamp: Date.now(),
      });
    });

    expect(await screen.findByText('AI question one?')).toBeInTheDocument();
    expect(screen.getByText('AI option A')).toBeInTheDocument();
    expect(screen.getByText(/AI quiz title/)).toBeInTheDocument();
    expect(screen.getByText('AI quiz summary')).toBeInTheDocument();
    expect(screen.queryByText('What is the main topic discussed in this video?')).not.toBeInTheDocument();

    await act(async () => {
      screen.getByText('AI option A').click();
    });
    await act(async () => {
      screen.getByRole('button', { name: /Next/i }).click();
    });
    expect(await screen.findByText('AI question two?')).toBeInTheDocument();

    await act(async () => {
      screen.getByRole('button', { name: /Skip/i }).click();
    });
    expect(await screen.findByText('AI question three?')).toBeInTheDocument();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
});
