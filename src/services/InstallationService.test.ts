import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerExtensionUser } from './InstallationService';
import { PREFERENCES_STORAGE_KEY } from './PreferencesService';

const stored: Record<string, unknown> = {};
const cookieSet = vi.fn(async () => ({}));
const get = vi.fn(async (key: string) => ({ [key]: stored[key] }));
const set = vi.fn(async (values: Record<string, unknown>) => Object.assign(stored, values));

const quota = { remaining: 10, limit: 10, resetAt: '2026-12-23T00:00:00.000Z' };

beforeEach(() => {
  Object.keys(stored).forEach((key) => delete stored[key]);
  get.mockClear();
  set.mockClear();
  cookieSet.mockClear();
  vi.stubGlobal('chrome', {
    storage: { local: { get, set } },
    cookies: { set: cookieSet },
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
});
