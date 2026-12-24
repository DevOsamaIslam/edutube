import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface OpenRouterMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface FreeModel {
  id: string;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  supported_parameters?: string[];
}

interface OpenRouterResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
}

const freeModels = JSON.parse(
  readFileSync(path.join(__dirname, '../free-models.json'), 'utf8'),
) as FreeModel[];
const textChatModels = freeModels.filter((model) => {
  const input = model.architecture?.input_modalities || [];
  const output = model.architecture?.output_modalities || [];
  const parameters = model.supported_parameters || [];
  return model.id !== 'openrouter/free' && input.includes('text') && output.includes('text') &&
    !output.includes('audio') &&
    (parameters.includes('max_tokens') || parameters.includes('max_completion_tokens'));
});

export class OpenRouterError extends Error {
  constructor(message: string, public readonly status = 502) {
    super(message);
    this.name = 'OpenRouterError';
  }
}

// Keep the last successful model in memory and try it first on later calls.
let preferredModel: string | undefined;

function modelCandidates(configuredModel: string): string[] {
  const candidates = [...new Set([...textChatModels.map((model) => model.id), configuredModel])];
  if (!preferredModel || !candidates.includes(preferredModel)) return candidates;
  return [preferredModel, ...candidates.filter((candidate) => candidate !== preferredModel)];
}

function messageText(data: OpenRouterResponse | null): string {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => {
    if (typeof part === 'string') return part;
    if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') return part.text;
    if (part && typeof part === 'object' && 'content' in part && typeof part.content === 'string') return part.content;
    return '';
  }).join('');
}

async function fetchCandidate({
  apiKey,
  model,
  messages,
  maxTokens,
  temperature,
  disableReasoning,
  signal,
}: {
  apiKey: string;
  model: string;
  messages: OpenRouterMessage[];
  maxTokens: number;
  temperature?: number;
  disableReasoning: boolean;
  signal: AbortSignal;
}): Promise<string> {
  const modelInfo = freeModels.find((item) => item.id === model);
  const payload: Record<string, unknown> = {
    model,
    messages,
    max_tokens: maxTokens,
    temperature,
  };
  if (disableReasoning && modelInfo?.supported_parameters?.includes('include_reasoning')) {
    payload.include_reasoning = false;
  }
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  const data = await response.json().catch(() => null) as OpenRouterResponse | null;
  if (!response.ok) {
    if (response.status === 429) throw new OpenRouterError('OpenRouter rate limit reached', 429);
    if (response.status === 401 || response.status === 403) {
      throw new OpenRouterError('OpenRouter rejected the server credential');
    }
    throw new OpenRouterError('OpenRouter request failed');
  }
  const text = messageText(data);
  if (!text.trim()) throw new OpenRouterError('AI returned no text response');
  return text;
}

/** Try the configured model and then text-capable free fallbacks. */
export async function requestOpenRouter({
  apiKey,
  model,
  messages,
  maxTokens,
  temperature,
  disableReasoning = false,
  validate,
  operation = 'chat',
  timeoutMs = 90_000,
  attemptTimeoutMs = 20_000,
}: {
  apiKey: string;
  model: string;
  messages: OpenRouterMessage[];
  maxTokens: number;
  temperature?: number;
  disableReasoning?: boolean;
  validate?: (text: string) => unknown;
  operation?: 'chat' | 'quiz';
  timeoutMs?: number;
  attemptTimeoutMs?: number;
}): Promise<string> {
  const overallController = new AbortController();
  const overallTimer = setTimeout(() => overallController.abort(), timeoutMs);
  console.error(`[openrouter] start operation=${operation} model=${model} timeoutMs=${timeoutMs} attemptTimeoutMs=${attemptTimeoutMs}`);
  let lastError = new OpenRouterError('Unable to reach OpenRouter');
  let sawRateLimit = false;
  try {
    // Try each model sequentially; never start the next request until this one settles.
    for (const candidate of modelCandidates(model)) {
      if (overallController.signal.aborted) break;
      const attemptController = new AbortController();
      const attemptStartedAt = Date.now();
      const attemptTimer = setTimeout(() => attemptController.abort(), attemptTimeoutMs);
      try {
        const signal = AbortSignal.any([overallController.signal, attemptController.signal]);
        const text = await fetchCandidate({
          apiKey, model: candidate, messages, maxTokens, temperature, disableReasoning, signal,
        });
        validate?.(text);
        preferredModel = candidate;
        console.error(`[openrouter] success operation=${operation} model=${candidate} durationMs=${Date.now() - attemptStartedAt}`);
        return text;
      } catch (error) {
        console.error(`[openrouter] attempt_failed operation=${operation} model=${candidate} durationMs=${Date.now() - attemptStartedAt} error=${error instanceof Error ? error.message : String(error)}`);
        if (overallController.signal.aborted) break;
        if (error instanceof OpenRouterError && error.message.includes('rate limit')) sawRateLimit = true;
        if (error instanceof OpenRouterError && error.message.includes('rejected')) break;
        lastError = error instanceof OpenRouterError
          ? error
          : new OpenRouterError(error instanceof Error && error.name === 'AbortError'
            ? 'AI request timed out' : 'Unable to reach OpenRouter',
          error instanceof Error && error.name === 'AbortError' ? 504 : 502);
      } finally {
        clearTimeout(attemptTimer);
      }
    }
  } finally {
    clearTimeout(overallTimer);
  }
  if (overallController.signal.aborted && lastError.message === 'Unable to reach OpenRouter') {
    console.error(`[openrouter] failed operation=${operation} model=${model} status=504 error=AI request timed out overallTimedOut=true`);
    throw new OpenRouterError('AI request timed out', 504);
  }
  if (sawRateLimit) {
    console.error(`[openrouter] failed operation=${operation} model=${model} status=429 error=OpenRouter rate limit reached`);
    throw new OpenRouterError('OpenRouter rate limit reached', 429);
  }
  console.error(`[openrouter] failed operation=${operation} model=${model} status=${lastError.status} error=${lastError.message}`);
  throw lastError;
}
