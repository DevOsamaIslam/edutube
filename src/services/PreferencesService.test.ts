import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  getPreferences,
  savePreferences,
  updatePreferences,
} from './PreferencesService';

const stored: Record<string, unknown> = {};
const get = vi.fn(async (key: string) => ({ [key]: stored[key] }));
const set = vi.fn(async (values: Record<string, unknown>) => {
  Object.assign(stored, values);
});

beforeEach(() => {
  Object.keys(stored).forEach((key) => delete stored[key]);
  get.mockClear();
  set.mockClear();
  vi.stubGlobal('chrome', {
    storage: {
      local: { get, set },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('PreferencesService', () => {
  it('defaults both languages to English', async () => {
    await expect(getPreferences()).resolves.toEqual(DEFAULT_PREFERENCES);
  });

  it('persists languages, AI mode, appearance, and API key independently', async () => {
    await savePreferences({
      quizLanguage: 'es',
      interfaceLanguage: 'fr',
      aiMode: 'local',
      darkMode: false,
      apiKey: 'existing-key',
    });
    expect(stored[PREFERENCES_STORAGE_KEY]).toEqual({
      quizLanguage: 'es',
      interfaceLanguage: 'fr',
      aiMode: 'local',
      darkMode: false,
      apiKey: 'existing-key',
    });

    await expect(updatePreferences({ quizLanguage: 'de', aiMode: 'remote', darkMode: true })).resolves.toEqual({
      quizLanguage: 'de',
      interfaceLanguage: 'fr',
      aiMode: 'remote',
      darkMode: true,
      apiKey: 'existing-key',
    });
  });

  it('falls back to defaults for invalid stored data', async () => {
    stored[PREFERENCES_STORAGE_KEY] = { quizLanguage: 'not-a-language' };
    await expect(getPreferences()).resolves.toEqual(DEFAULT_PREFERENCES);
  });
});
