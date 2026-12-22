import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { YouTubeService } from './YouTubeService';

beforeEach(() => {
  vi.clearAllMocks();
  // Reset the singleton by creating a fresh instance for tests
});

afterEach(() => {
  // Clean up any event listeners
  try {
    window.removeEventListener('yt-playback-event', () => {});
    window.removeEventListener('play', () => {});
    window.removeEventListener('pause', () => {});
    window.removeEventListener('seeking', () => {});
    window.removeEventListener('ended', () => {});
  } catch (e) {
    // ignore
  }
});

describe('YouTubeService', () => {
  it('should be instantiable', () => {
    const service = new YouTubeService();
    expect(service).toBeInstanceOf(YouTubeService);
  });

  it('should emit play event', () => {
    const service = new YouTubeService();
    const handler = vi.fn();
    service.on('play', handler);

    service.emit('play', {
      type: 'play',
      videoId: 'test123',
      currentTime: 10,
      duration: 100,
      timestamp: Date.now(),
    });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].videoId).toBe('test123');
  });

  it('should emit pause event', () => {
    const service = new YouTubeService();
    const handler = vi.fn();
    service.on('pause', handler);

    service.emit('pause', {
      type: 'pause',
      videoId: 'test123',
      currentTime: 30,
      duration: 100,
      timestamp: Date.now(),
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should emit seek event', () => {
    const service = new YouTubeService();
    const handler = vi.fn();
    service.on('seek', handler);

    service.emit('seek', {
      type: 'seek',
      videoId: 'test123',
      currentTime: 60,
      duration: 100,
      timestamp: Date.now(),
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should emit finished event', () => {
    const service = new YouTubeService();
    const handler = vi.fn();
    service.on('finished', handler);

    service.emit('finished', {
      type: 'finished',
      videoId: 'test123',
      currentTime: 100,
      duration: 100,
      timestamp: Date.now(),
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should emit ended event', () => {
    const service = new YouTubeService();
    const handler = vi.fn();
    service.on('ended', handler);

    service.emit('ended', {
      type: 'ended',
      videoId: 'test123',
      currentTime: 100,
      duration: 100,
      timestamp: Date.now(),
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should set video ID', () => {
    const service = new YouTubeService();
    // @ts-ignore - accessing private for test
    expect(service.videoId).toBeNull();
    service.setVideoId('abc123');
    // @ts-ignore
    expect(service.videoId).toBe('abc123');
  });

  it('should emit timeupdate with playback position and duration', () => {
    const service = new YouTubeService();
    service.setVideoId('abc123');
    const video = document.createElement('video');
    Object.defineProperty(video, 'currentTime', { value: 80, configurable: true });
    Object.defineProperty(video, 'duration', { value: 100, configurable: true });
    document.body.appendChild(video);
    service.startListening();

    const handler = vi.fn();
    service.on('timeupdate', handler);
    video.dispatchEvent(new Event('timeupdate'));

    expect(handler).toHaveBeenCalledWith(expect.objectContaining({
      type: 'timeupdate', videoId: 'abc123', currentTime: 80, duration: 100,
    }));
    service.stopListening();
    video.remove();
  });

  it('should start and stop listening', () => {
    const service = new YouTubeService();
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    service.startListening();
    expect(addSpy).toHaveBeenCalledWith('yt-playback-event', expect.any(Function));

    service.stopListening();
    expect(removeSpy).toHaveBeenCalledWith('yt-playback-event', expect.any(Function));

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it('should emit ended when a video element fires its ended event', () => {
    const service = new YouTubeService();
    service.setVideoId('abc123');
    service.startListening();

    const video = document.createElement('video');
    document.body.appendChild(video);

    const handler = vi.fn();
    service.on('ended', handler);

    // Trigger the mutation observer path (runs as a microtask)
    document.body.appendChild(document.createElement('div'));

    return new Promise((resolve) => {
      setTimeout(() => {
        video.dispatchEvent(new Event('ended'));
        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler.mock.calls[0][0].videoId).toBe('abc123');

        service.stopListening();
        video.remove();
        resolve(undefined);
      }, 50);
    });
  });
});
