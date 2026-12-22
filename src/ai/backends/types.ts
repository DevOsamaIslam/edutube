/** Execution backends supported by the AI assistant. */
export type BackendMode = 'gpu' | 'cpu';

/** A single chat message, the common shape used by every backend. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Model record used by the registry. */
export interface ModelDef {
  /** Identifier sent to the backend (WebLLM modelId or HF model id). */
  id: string;
  /** Short display name. */
  name: string;
  /** One-line description. */
  description: string;
  /** Approximate download size of the artifacts (MB). */
  approxDownloadMB: number;
  /** Approximate GPU memory requirement (MB), or empty string for CPU/unknown. */
  vramMB: number | string;
  /** Context length. */
  context: string;
}

/** Progress reported by a backend while the model loads/streams. */
export interface BackendProgress {
  /** 0..1 ratio */
  progress: number;
  /** Human-readable status */
  text: string;
}

/** Shape returned by the load flow. */
export interface LoadResult {
  mode: BackendMode;
  /** True when the model was already cached and loaded from cache. */
  fromCache: boolean;
}

/** Event the worker emits back to the page. */
export type WorkerEvent =
  | { type: 'progress'; progress: number; text: string }
  | { type: 'token'; text: string }
  | { type: 'done'; fullText: string }
  | { type: 'loaded'; mode: BackendMode; modelId: string }
  | { type: 'unloaded' }
  | { type: 'error'; message: string };
