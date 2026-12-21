type AnyListener = (...args: any[]) => void;

/**
 * Minimal browser-compatible event emitter.
 * Replaces Node's `events` module, which is unavailable in extension content scripts.
 */
export class EventEmitter {
  private listeners: Map<string, Set<AnyListener>> = new Map();
  private maxListeners = 10;

  setMaxListeners(n: number): this {
    this.maxListeners = n;
    return this;
  }

  on(event: string, listener: AnyListener): this {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    const set = this.listeners.get(event)!;
    if (set.size >= this.maxListeners) {
      console.warn(`Max listeners (${this.maxListeners}) reached for event "${event}"`);
    }
    set.add(listener);
    return this;
  }

  off(event: string, listener: AnyListener): this {
    const set = this.listeners.get(event);
    if (set) {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(event);
    }
    return this;
  }

  once(event: string, listener: AnyListener): this {
    const wrapper: AnyListener = (...args: any[]) => {
      this.off(event, wrapper);
      listener(...args);
    };
    this.on(event, wrapper);
    return this;
  }

  emit(event: string, ...args: any[]): boolean {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return false;
    for (const listener of Array.from(set)) {
      try {
        listener(...args);
      } catch (err) {
        console.error(`Error in listener for "${event}":`, err);
      }
    }
    return true;
  }

  removeAllListeners(event?: string): this {
    if (event === undefined) {
      this.listeners.clear();
    } else {
      this.listeners.delete(event);
    }
    return this;
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}

export default EventEmitter;
