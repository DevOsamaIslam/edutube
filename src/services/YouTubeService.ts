import { EventEmitter } from '../utils/EventEmitter';

export type YouTubeEventType = 'play' | 'pause' | 'seek' | 'finished' | 'ended';

export interface YouTubeEvent {
  type: YouTubeEventType;
  videoId: string | null;
  currentTime: number;
  duration: number;
  timestamp: number;
}

export class YouTubeService extends EventEmitter {
  private videoId: string | null = null;
  private isListening = false;
  private lastEventTime = 0;
  private readonly DEBOUNCE_MS = 300;

  constructor() {
    super();
    this.setMaxListeners(20);
  }

  /**
   * Start listening to YouTube video playback events on the page.
   * Works with both the YouTube embed player and the main youtube.com page.
   */
  startListening(): void {
    if (this.isListening) return;
    this.isListening = true;

    // Listen for custom events dispatched by content script or page
    window.addEventListener('yt-playback-event', this.handleYouTubeEvent as EventListener);

    // Also listen to native media events
    window.addEventListener('play', this.handleNativePlay);
    window.addEventListener('pause', this.handleNativePause);
    window.addEventListener('seeking', this.handleNativeSeek);
    window.addEventListener('ended', this.handleNativeEnded);
  }

  /**
   * Stop listening to playback events.
   */
  stopListening(): void {
    if (!this.isListening) return;
    this.isListening = false;

    window.removeEventListener('yt-playback-event', this.handleYouTubeEvent as EventListener);
    window.removeEventListener('play', this.handleNativePlay);
    window.removeEventListener('pause', this.handleNativePause);
    window.removeEventListener('seeking', this.handleNativeSeek);
    window.removeEventListener('ended', this.handleNativeEnded);
  }

  /**
   * Set the current video ID (called when a new video loads).
   */
  setVideoId(videoId: string | null): void {
    this.videoId = videoId;
  }

  private debounce = (fn: () => void) => {
    const now = Date.now();
    if (now - this.lastEventTime < this.DEBOUNCE_MS) return;
    this.lastEventTime = now;
    fn();
  };

  private handleYouTubeEvent = (event: Event) => {
    const detail = (event as CustomEvent).detail as Partial<YouTubeEvent>;
    if (!detail || !detail.type) return;
    this.emit(detail.type, {
      ...detail,
      videoId: detail.videoId ?? this.videoId,
      timestamp: Date.now(),
    } as YouTubeEvent);
  };

  private handleNativePlay = () => {
    this.debounce(() => {
      this.emit('play', {
        type: 'play',
        videoId: this.videoId,
        currentTime: 0,
        duration: 0,
        timestamp: Date.now(),
      });
    });
  };

  private handleNativePause = () => {
    this.debounce(() => {
      this.emit('pause', {
        type: 'pause',
        videoId: this.videoId,
        currentTime: 0,
        duration: 0,
        timestamp: Date.now(),
      });
    });
  };

  private handleNativeSeek = () => {
    this.debounce(() => {
      this.emit('seek', {
        type: 'seek',
        videoId: this.videoId,
        currentTime: 0,
        duration: 0,
        timestamp: Date.now(),
      });
    });
  };

  private handleNativeEnded = () => {
    this.emit('ended', {
      type: 'ended',
      videoId: this.videoId,
      currentTime: 0,
      duration: 0,
      timestamp: Date.now(),
    });
    // Also emit 'finished' as an alias for overlay triggering
    this.emit('finished', {
      type: 'finished',
      videoId: this.videoId,
      currentTime: 0,
      duration: 0,
      timestamp: Date.now(),
    });
  };
}

export const youtubeService = new YouTubeService();
export default youtubeService;
