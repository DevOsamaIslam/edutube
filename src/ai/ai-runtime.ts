import { detectWebGPU, defaultModelForMode, getModelDef, modelsForMode } from './backends/registry';
import type { BackendMode, ChatMessage, LoadResult, ModelDef, BackendProgress, WorkerEvent } from './backends/types';

/**
 * Dedicated AI runtime manager.
 *
 * Owns the dedicated inference worker and encapsulates the selection logic:
 *   1. Auto mode: attempt GPU (WebLLM/WebGPU) first; on failure, fall back to
 *      the CPU backend (Transformers.js).
 *   2. Manual mode: GPU only, or CPU only.
 *
 * The chat UI and the AI service interface are kept independent of the
 * underlying backend — the runtime exposes a single load/unload/generate
 * shape regardless of GPU vs CPU.
 */
export type BackendModeChoice = 'auto' | 'gpu' | 'cpu';

export interface RuntimeState {
  mode: BackendMode | 'auto' | null;
  gpuSupported: boolean;
  gpuAdapterError?: string;
  selectedModelId: string;
  loadedModelId: string | null;
  isReady: boolean;
  error?: string;
}

export interface RuntimeCallbacks {
  onProgress?: (progress: BackendProgress) => void;
  onModeDetected?: (mode: BackendMode, detail: { fromCache: boolean }) => void;
  onError?: (message: string) => void;
  onToken?: (text: string) => void;
  onDone?: (fullText: string) => void;
}

export class AIRuntime {
  private worker: Worker | null = null;
  private pending: { event?: BackendMode | null; resolve: (result: LoadResult) => void; reject: (err: Error) => void } | null = null;
  private pendingGenerate: { onToken: (text: string) => void; resolve: (fullText: string) => void; reject: (err: Error) => void; fullText: string } | null = null;

  /**
   * Probe WebGPU support without assuming the API exists.
   */
  static async detectWebGPU(): Promise<{ supported: boolean; error?: string }> {
    const result = await detectWebGPU();
    return { supported: result.supported, error: result.error };
  }

  /**
   * Create the dedicated inference worker. One per page.
   */
  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./inference-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerEvent>) => {
      const msg = event.data;
      this.handleWorkerMessage(msg);
    };
    worker.onerror = (event: ErrorEvent) => {
      const message = event.message || 'Inference worker error';
      if (this.pending) {
        this.pending.reject(new Error(message));
        this.pending = null;
      }
      if (this.pendingGenerate) {
        this.pendingGenerate.reject(new Error(message));
        this.pendingGenerate = null;
      }
    };
    this.worker = worker;
    return worker;
  }

  private handleWorkerMessage(msg: WorkerEvent) {
    if (msg.type === 'progress') {
      this.reportProgress(msg.progress, msg.text);
    } else if (msg.type === 'token') {
      this.pendingGenerate?.onToken(msg.text);
      if (this.pendingGenerate) this.pendingGenerate.fullText += msg.text;
    } else if (msg.type === 'done') {
      const resolve = this.pendingGenerate?.resolve;
      const fullText = msg.fullText ?? this.pendingGenerate?.fullText ?? '';
      this.pendingGenerate = null;
      resolve?.(fullText);
    } else if (msg.type === 'loaded') {
      const pending = this.pending;
      this.pending = null;
      pending?.resolve({ mode: msg.mode, fromCache: false });
    } else if (msg.type === 'unloaded') {
      // unload has no pending promise; nothing to resolve
    } else if (msg.type === 'error') {
      const pending = this.pending;
      this.pending = null;
      if (pending) {
        pending.reject(new Error(msg.message));
      }
      if (this.pendingGenerate) {
        this.pendingGenerate.reject(new Error(msg.message));
        this.pendingGenerate = null;
      }
    }
  }

  private progressListener: ((progress: number, text: string) => void) | null = null;

  private reportProgress(progress: number, text: string) {
    if (this.progressListener) this.progressListener(progress, text);
  }

  /**
   * Set the progress callback used by the current load.
   */
  setProgressListener(cb: ((progress: number, text: string) => void) | null) {
    this.progressListener = cb;
  }

  /**
   * Load the model for the chosen mode. 'auto' tries GPU first, then CPU.
   */
  async load(mode: BackendModeChoice, modelId: string): Promise<LoadResult> {
    if (mode === 'gpu') {
      // GPU-only: if this fails, the caller surfaces the error.
      return this.loadMode('gpu', modelId);
    }
    if (mode === 'cpu') {
      return this.loadMode('cpu', modelId);
    }
    // auto: try GPU first; fall back to CPU on any failure
    try {
      return await this.loadMode('gpu', modelId);
    } catch (gpuError) {
      // GPU failed — fall back to CPU
      const cpuResult = await this.loadMode('cpu', this.cpuModelIdFor(modelId));
      return cpuResult;
    }
  }

  /** Map a GPU-mode model id onto the CPU catalog where relevant. */
  private cpuModelIdFor(modelId: string): string {
    const gpuModel = getModelDef('gpu', modelId);
    if (gpuModel) {
      // Best-effort mapping: pick the smallest CPU model that matches width
      // (prefer the same-size CPU model when it exists).
      const cpuModels = modelsForMode('cpu');
      if (gpuModel.id.includes('360M')) return 'onnx-community/SmolLM2-360M-Instruct-ONNX';
      if (gpuModel.id.includes('135M')) return 'onnx-community/SmolLM2-135M-ONNX';
      if (gpuModel.id.includes('1.7B')) return 'onnx-community/Qwen3-0.6B-ONNX';
      if (gpuModel.id.includes('1B') || gpuModel.id.includes('1.1B')) return 'onnx-community/Qwen3-0.6B-ONNX';
      return cpuModels[0].id;
    }
    const cpuModels = modelsForMode('cpu');
    return cpuModels.find((m) => m.id === modelId)?.id ?? defaultModelForMode('cpu');
  }

  private async loadMode(mode: BackendMode, modelId: string): Promise<LoadResult> {
    const worker = this.ensureWorker();
    return new Promise<LoadResult>((resolve, reject) => {
      this.pending = { event: mode, resolve, reject };
      worker.postMessage({ type: 'load', mode, modelId });
      // Safety timeout — give up if the worker never responds.
      setTimeout(() => {
        if (this.pending) {
          this.pending = null;
          reject(new Error('Timed out waiting for the inference worker'));
        }
      }, 300_000); // 5 minutes max load time (download can be large)
    });
  }

  /** Generate a reply — streams tokens back through `onToken`. */
  async generate(
    messages: ChatMessage[],
    onToken: (text: string) => void,
    options: { maxTokens?: number } = {},
  ): Promise<string> {
    const worker = this.ensureWorker();
    return new Promise<string>((resolve, reject) => {
      this.pendingGenerate = { onToken, resolve, reject, fullText: '' };
      worker.postMessage({ type: 'generate', messages, maxTokens: options.maxTokens ?? 512 });
      setTimeout(() => {
        if (this.pendingGenerate) {
          this.pendingGenerate = null;
          reject(new Error('Generation timed out'));
        }
      }, 600_000); // 10 minutes max generation time
    });
  }

  /** Unload the model and release the worker. */
  async unload(): Promise<void> {
    if (this.worker) {
      this.worker.postMessage({ type: 'unload' });
      // Give the worker a moment to acknowledge before terminating.
      await new Promise((r) => setTimeout(r, 200));
      this.worker.terminate();
      this.worker = null;
    }
    this.pendingGenerate = null;
    this.pending = null;
  }

  /** Terminate the worker without unloading (e.g. on unmount). */
  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pendingGenerate = null;
    this.pending = null;
  }
}

/** Format an MB number for display. */
export function formatMB(mb: number | string): string {
  if (typeof mb === 'string') return mb;
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}
