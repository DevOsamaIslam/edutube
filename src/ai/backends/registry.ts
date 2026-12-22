import type { BackendMode, ModelDef } from './types';

/**
 * Model catalogs for the two inference backends.
 *
 * GPU models are WebLLM (MLC-converted) artifacts and require WebGPU.
 * CPU models are ONNX (q4f16-quantized) artifacts loaded via Transformers.js
 * through the ONNX Runtime WebAssembly execution provider.
 *
 * Sizes are approximate (download size of the weights + VRAM requirement).
 */
export const GPU_MODELS: ModelDef[] = [
  {
    id: 'SmolLM2-360M-Instruct-q4f16_1-MLC',
    name: 'SmolLM2 360M (WebGPU)',
    description: 'Small, fast WebLLM model for lighter devices.',
    approxDownloadMB: 100,
    vramMB: 376,
    context: '4K',
  },
  {
    id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    name: 'Llama 3.2 1B (WebGPU)',
    description: 'Balanced quality and size for in-browser chat.',
    approxDownloadMB: 450,
    vramMB: 880,
    context: '4K',
  },
  {
    id: 'SmolLM2-1.7B-Instruct-q4f16_1-MLC',
    name: 'SmolLM2 1.7B (WebGPU)',
    description: 'Larger model, still runs on integrated GPUs.',
    approxDownloadMB: 800,
    vramMB: 1700,
    context: '4K',
  },
  {
    id: 'TinyLlama-1.1B-Chat-v1.0-q4f16_1-MLC',
    name: 'TinyLlama 1.1B (WebGPU)',
    description: 'Small chat model for lighter devices.',
    approxDownloadMB: 450,
    vramMB: 697,
    context: '2K',
  },
];

export const CPU_MODELS: ModelDef[] = [
  {
    id: 'onnx-community/SmolLM2-135M-ONNX',
    name: 'SmolLM2 135M (CPU)',
    description: 'Tiny CPU model — fast to download and run.',
    approxDownloadMB: 117,
    vramMB: '—',
    context: '4K',
  },
  {
    id: 'onnx-community/SmolLM2-360M-Instruct-ONNX',
    name: 'SmolLM2 360M (CPU)',
    description: 'Balanced CPU chat model.',
    approxDownloadMB: 272,
    vramMB: '—',
    context: '4K',
  },
  {
    id: 'onnx-community/Qwen3-0.6B-ONNX',
    name: 'Qwen3 0.6B (CPU)',
    description: 'Smaller quality-oriented CPU model.',
    approxDownloadMB: 570,
    vramMB: '—',
    context: '8K',
  },
];

export const DEFAULT_GPU_MODEL_ID = GPU_MODELS[0].id;
export const DEFAULT_CPU_MODEL_ID = CPU_MODELS[0].id;

export function getModelDef(mode: BackendMode, modelId: string): ModelDef | undefined {
  return (mode === 'gpu' ? GPU_MODELS : CPU_MODELS).find((m) => m.id === modelId);
}

export function defaultModelForMode(mode: BackendMode): string {
  return mode === 'gpu' ? DEFAULT_GPU_MODEL_ID : DEFAULT_CPU_MODEL_ID;
}

export function modelsForMode(mode: BackendMode): ModelDef[] {
  return mode === 'gpu' ? GPU_MODELS : CPU_MODELS;
}

/**
 * Check WebGPU support. Do NOT assume navigator.gpu existing means a working
 * GPU adapter — request an actual adapter.
 */
export async function detectWebGPU(): Promise<{ supported: boolean; adapter?: unknown; error?: string }> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
    return { supported: false, error: 'navigator.gpu is unavailable' };
  }
  try {
    const gpu = (navigator as any).gpu;
    let adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
    if (!adapter) {
      adapter = await gpu.requestAdapter({ powerPreference: 'low-power' }).catch(() => null);
    }
    if (!adapter) {
      adapter = await gpu.requestAdapter().catch(() => null);
    }
    if (adapter) {
      return { supported: true, adapter };
    }
    return { supported: false, error: 'The GPU failed to provide a WebGPU adapter' };
  } catch (err) {
    return { supported: false, error: err instanceof Error ? err.message : String(err) };
  }
}
