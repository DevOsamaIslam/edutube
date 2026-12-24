import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureExtensionRegistration, registerExtensionUser } from './InstallationService';
import { PREFERENCES_STORAGE_KEY } from './PreferencesService';

const stored: Record<string, unknown> = {};
const cookieSet = vi.fn(async () => ({}));
const cookieGet = vi.fn(async (): Promise<{ value: string } | null> => null);
const get = vi.fn(async (key: string) => ({ [key]: stored[key] }));
const set = vi.fn(async (values: Record<string, unknown>) => Object.assign(stored, values));

const quota = { remaining: 10, limit: 10, resetAt: '2026-12-23T00:00:00.000Z' };

beforeEach(() => {
  Object.keys(stored).forEach((key) => delete stored[key]);
  get.mockClear();
  set.mockClear();
  cookieSet.mockClear();
  cookieGet.mockReset();
  cookieGet.mockImplementation(async () => null);
  vi.stubGlobal('chrome', {
    storage: { local: { get, set } },
    cookies: { set: cookieSet, get: cookieGet },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('InstallationService', () => {
  it('stores the generated key and a persistent browser cookie', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, apiKey: 'generated-key', persistentToken: 'persistent-token', quota }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(registerExtensionUser()).resolves.toMatchObject({ apiKey: 'generated-key' });
    expect(stored[PREFERENCES_STORAGE_KEY]).toMatchObject({ apiKey: 'generated-key', aiMode: 'remote' });
    expect(stored.edutube_persistent_token).toBe('persistent-token');
    expect(cookieSet).toHaveBeenCalledWith(expect.objectContaining({
      name: 'edutube_user',
      value: 'persistent-token',
      httpOnly: true,
    }));
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ credentials: 'include' }));
  });

  it('rejects an unknown key without replacing the saved preferences', async () => {
    stored[PREFERENCES_STORAGE_KEY] = {
      quizLanguage: 'en', interfaceLanguage: 'en', aiMode: 'remote', apiKey: 'old-key',
    };
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      json: async () => ({ error: 'Invalid or missing API key' }),
    })));

    await expect(registerExtensionUser('unknown-key')).rejects.toThrow('Invalid or missing API key');
    expect(stored[PREFERENCES_STORAGE_KEY]).toMatchObject({ apiKey: 'old-key' });
    expect(cookieSet).not.toHaveBeenCalled();
  });

  it('restores the API key from a browser cookie before using a saved key', async () => {
    stored[PREFERENCES_STORAGE_KEY] = {
      quizLanguage: 'en', interfaceLanguage: 'en', aiMode: 'remote', apiKey: 'old-key',
    };
    cookieGet.mockResolvedValue({ value: 'cookie-token' });
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, apiKey: 'restored-key', persistentToken: 'cookie-token', quota }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(ensureExtensionRegistration()).resolves.toMatchObject({ apiKey: 'restored-key' });
    const init = fetchMock.mock.calls[0][1]!;
    expect(JSON.parse(init.body as string)).toEqual({ persistentToken: 'cookie-token' });
    expect(stored[PREFERENCES_STORAGE_KEY]).toMatchObject({ apiKey: 'restored-key' });
  });

  it('registers a fresh user when the saved key is invalid and no cookie exists', async () => {
    stored[PREFERENCES_STORAGE_KEY] = {
      quizLanguage: 'en', interfaceLanguage: 'en', aiMode: 'remote', apiKey: 'old-key',
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Invalid or missing API key' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, apiKey: 'fresh-key', persistentToken: 'fresh-token', quota }),
      });
    vi.stubGlobal('fetch', fetchMock);

    await expect(ensureExtensionRegistration()).resolves.toMatchObject({ apiKey: 'fresh-key' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect(JSON.parse(secondInit.body as string)).toEqual({});
    expect(stored[PREFERENCES_STORAGE_KEY]).toMatchObject({ apiKey: 'fresh-key' });
  });
});
