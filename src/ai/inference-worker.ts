import { loadGpuBackend, generateGpu, type GpuBackend } from './backends/gpu-backend';
import { loadCpuBackend, generateCpu, type CpuBackend } from './backends/cpu-backend';
import type { BackendMode, ChatMessage } from './backends/types';

type Backend = GpuBackend | CpuBackend;

let loadedBackend: Backend | null = null;
let loadedMode: BackendMode | null = null;
let generationActive = false;

function post(msg: any) {
  (self as any).postMessage(msg);
}

const forward = (progress: { progress: number; text: string }) => {
  post({ type: 'progress', progress: progress.progress, text: progress.text });
};

async function handleLoad(message: { mode: BackendMode; modelId: string }) {
  const { mode, modelId } = message;
  if (loadedBackend) {
    await loadedBackend.unload().catch(() => {});
    loadedBackend = null;
    loadedMode = null;
  }

  if (mode === 'gpu') {
    const backend = await loadGpuBackend(modelId, forward);
    loadedBackend = backend;
    loadedMode = 'gpu';
  } else {
    const backend = await loadCpuBackend(modelId, forward);
    loadedBackend = backend;
    loadedMode = 'cpu';
  }

  post({ type: 'loaded', mode, modelId });
}

async function handleGenerate(message: { messages: ChatMessage[]; maxTokens?: number }) {
  if (!loadedBackend || !loadedMode) {
    throw new Error('No model is loaded. Load a model first.');
  }
  if (generationActive) {
    throw new Error('A generation is already in progress.');
  }

  generationActive = true;
  let fullText = '';
  try {
    const onToken = (text: string) => {
      fullText += text;
      post({ type: 'token', text });
    };
    if (loadedMode === 'gpu') {
      const text = await generateGpu(loadedBackend as GpuBackend, message.messages, onToken, {
        maxTokens: message.maxTokens,
      });
      fullText = text || fullText;
    } else {
      const text = await generateCpu(loadedBackend as CpuBackend, message.messages, onToken, {
        maxNewTokens: message.maxTokens,
      });
      fullText = text || fullText;
    }
    post({ type: 'done', fullText });
  } finally {
    generationActive = false;
  }
}

async function handleUnload() {
  if (loadedBackend) {
    await loadedBackend.unload().catch(() => {});
  }
  loadedBackend = null;
  loadedMode = null;
  post({ type: 'unloaded' });
}

(self as any).onmessage = (event: MessageEvent) => {
  const msg = event.data ?? {};
  (async () => {
    try {
      if (msg.type === 'load') {
        await handleLoad(msg);
      } else if (msg.type === 'generate') {
        await handleGenerate(msg);
      } else if (msg.type === 'unload') {
        await handleUnload();
      } else if (msg.type === 'ping') {
        post({ type: 'pong' });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      post({ type: 'error', message });
    }
  })();
};
