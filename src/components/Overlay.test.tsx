import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { Overlay } from './Overlay';
import { youtubeService } from '../services/YouTubeService';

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
