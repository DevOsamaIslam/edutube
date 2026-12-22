import { MLCEngine } from '@mlc-ai/web-llm';
import type { ChatMessage, BackendProgress } from './types';

export interface GpuBackend {
  mode: 'gpu';
  engine: MLCEngine;
  /** Unload the model and release the underlying resources. */
  unload(): Promise<void>;
}

/**
 * GPU backend — WebLLM + WebGPU.
 * Loaded inside the dedicated inference worker.
 */
export async function loadGpuBackend(
  modelId: string,
  onProgress: (progress: BackendProgress) => void,
): Promise<GpuBackend> {
  const engine = new MLCEngine({
    initProgressCallback: (report) => {
      onProgress({
        progress: Math.min(1, Math.max(0, report.progress ?? 0)),
        text: report.text || 'Loading model…',
      });
    },
  });
  await engine.reload(modelId);
  return {
    mode: 'gpu',
    engine,
    async unload() {
      await engine.unload();
    },
  };
}

/** Streaming chat completions through the GPU backend. */
export async function generateGpu(
  backend: GpuBackend,
  messages: ChatMessage[],
  onToken: (text: string) => void,
  options: { maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  const stream = (await backend.engine.chat.completions.create({
    messages: messages.map((m) => ({ role: m.role, content: m.content })) as any,
    stream: true,
    max_tokens: options.maxTokens ?? 512,
    temperature: options.temperature ?? 0.7,
  })) as AsyncIterable<{ choices?: Array<{ delta?: { content?: string } }> }>;

  let full = '';
  for await (const chunk of stream) {
    const delta = chunk?.choices?.[0]?.delta?.content ?? '';
    if (delta) {
      full += delta;
      onToken(delta);
    }
  }
  return full;
}
