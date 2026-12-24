import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const messages = [{ role: 'user' as const, content: 'Hello' }];

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

async function loadRequestOpenRouter() {
  vi.resetModules();
  return (await import('./openrouter')).requestOpenRouter;
}

function requestedModels(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return fetchMock.mock.calls.map((call) => {
    const init = call[1] as RequestInit;
    return JSON.parse(init.body as string).model as string;
  });
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('requestOpenRouter model fallback', () => {
  it('tries models in order and promotes the successful fallback', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(500, {}))
      .mockResolvedValueOnce(jsonResponse(200, { choices: [{ message: { content: 'first success' } }] }))
      .mockResolvedValueOnce(jsonResponse(200, { choices: [{ message: { content: 'next success' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    const requestOpenRouter = await loadRequestOpenRouter();
    const options = {
      apiKey: 'test-key',
      model: 'configured-model',
      messages,
      maxTokens: 20,
      timeoutMs: 1000,
      attemptTimeoutMs: 100,
    };

    await requestOpenRouter(options);
    await requestOpenRouter(options);

    expect(requestedModels(fetchMock)).toEqual([
      'nvidia/nemotron-3.5-lightning',
      'deepseek/deepseek-v4.1-flash-1214',
      'deepseek/deepseek-v4.1-flash-1214',
    ]);
  });

  it('does not promote a model whose response fails validation', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, { choices: [{ message: { content: 'invalid' } }] }))
      .mockResolvedValueOnce(jsonResponse(200, { choices: [{ message: { content: 'valid' } }] }))
      .mockResolvedValueOnce(jsonResponse(200, { choices: [{ message: { content: 'next' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    const requestOpenRouter = await loadRequestOpenRouter();
    const options = {
      apiKey: 'test-key',
      model: 'configured-model',
      messages,
      maxTokens: 20,
      timeoutMs: 1000,
      attemptTimeoutMs: 100,
      validate: (text: string) => {
        if (text === 'invalid') throw new Error('invalid response');
      },
    };

    await requestOpenRouter(options);
    await requestOpenRouter(options);

    expect(requestedModels(fetchMock)).toEqual([
      'nvidia/nemotron-3.5-lightning',
      'deepseek/deepseek-v4.1-flash-1214',
      'deepseek/deepseek-v4.1-flash-1214',
    ]);
  });

  it('waits for each model request before trying the next', async () => {
    let resolveFirst!: (response: Response) => void;
    const firstResponse = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => firstResponse)
      .mockResolvedValueOnce(jsonResponse(200, { choices: [{ message: { content: 'second success' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    const requestOpenRouter = await loadRequestOpenRouter();
    const pending = requestOpenRouter({
      apiKey: 'test-key',
      model: 'configured-model',
      messages,
      maxTokens: 20,
      timeoutMs: 5000,
      attemptTimeoutMs: 1000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveFirst(jsonResponse(500, {}));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await expect(pending).resolves.toBe('second success');
    expect(requestedModels(fetchMock)).toEqual([
      'nvidia/nemotron-3.5-lightning',
      'deepseek/deepseek-v4.1-flash-1214',
    ]);
  });
});
