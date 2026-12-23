import { pipeline, TextStreamer, env } from '@huggingface/transformers';
import type { ChatMessage, BackendProgress } from './types';

export interface CpuBackend {
  mode: 'cpu';
  /** The loaded text-generation pipeline. */
  generator: any;
  tokenizer: any;
  /** Dispose the underlying ONNX runtime session. */
  unload(): Promise<void>;
}

/**
 * CPU backend — Transformers.js with the ONNX Runtime WebAssembly execution
 * provider. Works without WebGPU. Loaded inside the dedicated inference
 * worker so the UI stays responsive.
 */
export async function loadCpuBackend(
  modelId: string,
  onProgress: (progress: BackendProgress) => void,
): Promise<CpuBackend> {
  // Configure the ONNX runtime to use the locally emitted assets, not the
  // default CDN paths. The CDN path triggers a blob: import that the
  // extension CSP blocks.
  const wasmUrl = new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm', import.meta.url).href;
  const mjsUrl = new URL('../../../node_modules/onnxruntime-web/dist/ort.webgpu.bundle.min.mjs', import.meta.url).href;
  // Disable the wasm pre-load path entirely — it wraps the local .mjs factory
  // in a blob: URL, which the extension CSP blocks. With useWasmCache off, the
  // local assets are fetched directly and imported as-is.
  (env as any).useWasmCache = false;
  (env as any).backends.onnx.wasm.wasmPaths = { mjs: mjsUrl, wasm: wasmUrl };
  (env as any).backends.onnx.wasm.proxy = false;
  (env as any).backends.onnx.wasm.numThreads = 1;

  const progressCb = (info: any) => {
    if (!info) return;
    if (info.status === 'progress_total' && typeof info.progress === 'number') {
      onProgress({
        progress: Math.min(1, info.progress / 100),
        text: `Downloading… ${Math.round(info.progress)}%`,
      });
    } else if (info.status === 'progress' && typeof info.progress === 'number') {
      onProgress({
        progress: Math.min(1, info.progress / 100),
        text: `Downloading ${info.file ?? ''} ${Math.round(info.progress)}%`,
      });
    }
  };

  const generator = await pipeline('text-generation', modelId, {
    device: 'wasm',
    dtype: 'q4f16',
    progress_callback: progressCb,
  });

  onProgress({ progress: 1, text: 'Model ready' });

  return {
    mode: 'cpu',
    generator,
    tokenizer: generator.tokenizer,
    async unload() {
      if (typeof generator?.dispose === 'function') {
        await generator.dispose();
      }
    },
  };
}

/** Streaming text generation through the CPU backend. */
export async function generateCpu(
  backend: CpuBackend,
  messages: ChatMessage[],
  onToken: (text: string) => void,
  options: { maxNewTokens?: number; doSample?: boolean } = {},
): Promise<string> {
  const stream = new TextStreamer(backend.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (text: string) => onToken(text),
  });

  const output = await backend.generator(messages as any, {
    max_new_tokens: options.maxNewTokens ?? 512,
    do_sample: options.doSample ?? false,
    streamer: stream,
  });

  // The final message content from the generator is the response.
  const fullText =
    Array.isArray(output) && output.length > 0 && typeof output[0] === 'object'
      ? (typeof output[0].generated_text === 'string'
          ? output[0].generated_text
          : output[0].generated_text?.at?.(-1)?.content ?? '')
      : '';

  return fullText;
}
