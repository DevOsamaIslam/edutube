import { z } from 'zod';

export const LANGUAGE_CODES = ['en', 'es', 'fr', 'de', 'he'] as const;
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const LANGUAGE_OPTIONS: ReadonlyArray<{ code: LanguageCode; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'he', label: 'עברית' },
];

export const AI_MODES = ['local', 'remote'] as const;
export type AiMode = (typeof AI_MODES)[number];

export const PreferencesSchema = z.object({
  quizLanguage: z.enum(LANGUAGE_CODES),
  interfaceLanguage: z.enum(LANGUAGE_CODES),
  aiMode: z.enum(AI_MODES),
  darkMode: z.boolean(),
  apiKey: z.string().max(512),
});

export type Preferences = z.infer<typeof PreferencesSchema>;

export const DEFAULT_PREFERENCES: Preferences = {
  quizLanguage: 'en',
  interfaceLanguage: 'en',
  aiMode: 'remote',
  darkMode: false,
  apiKey: '',
};

export const PREFERENCES_STORAGE_KEY = 'edutube_preferences';

function withDefaults(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  return { ...DEFAULT_PREFERENCES, ...value };
}

/** Read preferences, falling back to English when storage is unavailable or invalid. */
export async function getPreferences(): Promise<Preferences> {
  try {
    const stored = await chrome.storage.local.get(PREFERENCES_STORAGE_KEY);
    const parsed = PreferencesSchema.safeParse(withDefaults(stored[PREFERENCES_STORAGE_KEY]));
    return parsed.success ? parsed.data : { ...DEFAULT_PREFERENCES };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export async function savePreferences(preferences: Preferences): Promise<Preferences> {
  const parsed = PreferencesSchema.parse(preferences);
  await chrome.storage.local.set({ [PREFERENCES_STORAGE_KEY]: parsed });
  return parsed;
}

export async function updatePreferences(update: Partial<Preferences>): Promise<Preferences> {
  const current = await getPreferences();
  return savePreferences({ ...current, ...update });
}

/** Subscribe to preference changes in any extension page. */
export function subscribeToPreferences(
  callback: (preferences: Preferences) => void,
): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return () => {};

  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[PREFERENCES_STORAGE_KEY]) return;
    const parsed = PreferencesSchema.safeParse(
      withDefaults(changes[PREFERENCES_STORAGE_KEY].newValue),
    );
    callback(parsed.success ? parsed.data : { ...DEFAULT_PREFERENCES });
  };

  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
