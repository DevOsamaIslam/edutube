import { EventEmitter } from '../utils/EventEmitter';

export type YouTubeEventType = 'play' | 'pause' | 'seek' | 'timeupdate' | 'finished' | 'ended';

export interface YouTubeEvent {
  type: YouTubeEventType;
  videoId: string | null;
  currentTime: number;
  duration: number;
  timestamp: number;
}

/**
 * Listens to YouTube playback by attaching media listeners to the <video>
 * elements. We do this the same way the YouTube enhancer project does:
 * monkey-patch HTMLMediaElement.prototype.play so the listeners are attached
 * when playback actually starts — YouTube swaps <video> elements during SPA
 * navigation and ad breaks, and a listener attached to a stale element never
 * fires. We also re-scan the DOM on mutations as a fallback.
 */
export class YouTubeService extends EventEmitter {
  private videoId: string | null = null;
  private isListening = false;
  private lastEventTime = 0;
  private attachedVideos = new WeakSet<HTMLVideoElement>();
  private observer: MutationObserver | null = null;
  private readonly DEBOUNCE_MS = 300;

  constructor() {
    super();
    this.setMaxListeners(20);
  }

  /**
   * Start listening to YouTube video playback events on the page.
   */
  startListening(): void {
    if (this.isListening) return;
    this.isListening = true;

    // Custom events dispatched by other content script logic
    window.addEventListener('yt-playback-event', this.handleYouTubeEvent as EventListener);

    // Attach listeners the moment any video element starts playing
    // (the enhancer's play-patch pattern)
    this.patchPlay();

    this.attachToAllVideos();

    // Re-attach to any new video elements YouTube swaps in (SPA navigation)
    this.observer = new MutationObserver(() => this.attachToAllVideos());
    if (document.body) {
      this.observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  /**
   * Stop listening to playback events.
   */
  stopListening(): void {
    if (!this.isListening) return;
    this.isListening = false;

    window.removeEventListener('yt-playback-event', this.handleYouTubeEvent as EventListener);
    this.observer?.disconnect();
    this.observer = null;
  }

  /**
   * Set the current video ID (called when a new video loads).
   */
  setVideoId(videoId: string | null): void {
    this.videoId = videoId;
  }

  private patchPlay(): void {
    const original = HTMLMediaElement.prototype.play;
    const service = this;
    HTMLMediaElement.prototype.play = function (this: HTMLVideoElement) {
      service.attachToVideo(this);
      return original.call(this);
    };
  }

  private attachToAllVideos(): void {
    document.querySelectorAll('video').forEach((video) => this.attachToVideo(video as HTMLVideoElement));
  }

  private attachToVideo(video: HTMLVideoElement): void {
    if (this.attachedVideos.has(video)) return;
    this.attachedVideos.add(video);

    video.addEventListener('play', () => {
      this.debounce(() => this.emit('play', this.buildEvent('play', video)));
    });
    video.addEventListener('pause', () => {
      this.debounce(() => this.emit('pause', this.buildEvent('pause', video)));
    });
    video.addEventListener('seeking', () => {
      this.debounce(() => this.emit('seek', this.buildEvent('seek', video)));
    });
    video.addEventListener('timeupdate', () => {
      this.emit('timeupdate', this.buildEvent('timeupdate', video));
    });
    video.addEventListener('ended', () => {
        const event = this.buildEvent('ended', video);
      this.emit('ended', event);
      // Also emit 'finished' as an alias for overlay triggering
      this.emit('finished', { ...event, type: 'finished' });
    });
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

  private buildEvent(type: YouTubeEventType, video: HTMLVideoElement): YouTubeEvent {
    return {
      type,
      videoId: this.videoId,
      currentTime: video.currentTime,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      timestamp: Date.now(),
    };
  }
}

export const youtubeService = new YouTubeService();
export default youtubeService;
