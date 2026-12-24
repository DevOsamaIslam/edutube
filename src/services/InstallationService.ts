import { z } from 'zod';
import { BACKEND_URL, PERSISTENT_COOKIE_MAX_AGE_SECONDS, PERSISTENT_COOKIE_NAME } from './backend-config';
import type { QuotaInfo } from './backend-contract';
import { getPreferences, updatePreferences } from './PreferencesService';

const PERSISTENT_TOKEN_STORAGE_KEY = 'edutube_persistent_token';

const RegistrationResponseSchema = z.object({
  ok: z.literal(true),
  apiKey: z.string().min(1).max(512),
  persistentToken: z.string().min(1).max(256),
  quota: z.object({
    remaining: z.number().int().min(0),
    limit: z.number().int().positive(),
    resetAt: z.string(),
    credits: z.number().int().nonnegative().optional(),
  }),
});

class RegistrationError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'RegistrationError';
  }
}

export interface RegistrationResult {
  apiKey: string;
  persistentToken: string;
  quota: QuotaInfo;
}

async function getPersistentToken(): Promise<string> {
  try {
    if (typeof chrome !== 'undefined' && chrome.cookies?.get) {
      const cookie = await chrome.cookies.get({
        url: `${BACKEND_URL}/`,
        name: PERSISTENT_COOKIE_NAME,
      });
      if (cookie?.value) return cookie.value;
    }
  } catch {
    // Fall through to the stored token.
  }
  try {
    const stored = await chrome.storage.local.get(PERSISTENT_TOKEN_STORAGE_KEY);
    const value = stored[PERSISTENT_TOKEN_STORAGE_KEY];
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
}

async function setPersistentToken(token: string): Promise<void> {
  await chrome.storage.local.set({ [PERSISTENT_TOKEN_STORAGE_KEY]: token });
}

/** Keep a browser-level cookie as well as the server's Set-Cookie header. */
async function persistBrowserCookie(token: string): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.cookies?.set) return;
  try {
    await chrome.cookies.set({
      url: `${BACKEND_URL}/`,
      name: PERSISTENT_COOKIE_NAME,
      value: token,
      path: '/',
      expirationDate: Date.now() / 1000 + PERSISTENT_COOKIE_MAX_AGE_SECONDS,
      httpOnly: true,
      secure: false,
      sameSite: 'no_restriction',
    });
  } catch (error) {
    // The server cookie still works in browsers that disallow extension cookie writes.
    console.warn('Could not persist the installation cookie:', error);
  }
}

/** Register on first install, restore by cookie, or validate a user-supplied key. */
export async function registerExtensionUser(apiKey?: string): Promise<RegistrationResult> {
  const persistentToken = await getPersistentToken();
  const response = await fetch(`${BACKEND_URL}/api/register`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: apiKey?.trim() || undefined,
      persistentToken: persistentToken || undefined,
    }),
  });
  const data: unknown = await response.json().catch(() => null);
  const parsed = RegistrationResponseSchema.safeParse(data);
  if (!response.ok || !parsed.success) {
    const message = typeof data === 'object' && data !== null && 'error' in data &&
      typeof data.error === 'string' ? data.error : 'Could not register with the backend';
    throw new RegistrationError(message, response.status);
  }
  await setPersistentToken(parsed.data.persistentToken);
  await persistBrowserCookie(parsed.data.persistentToken);
  await updatePreferences({ apiKey: parsed.data.apiKey });
  return parsed.data;
}

/** Restore by cookie first, then validate a saved key or register a new user. */
export async function ensureExtensionRegistration(): Promise<RegistrationResult> {
  if (await getPersistentToken()) {
    return registerExtensionUser();
  }

  const preferences = await getPreferences();
  if (preferences.apiKey) {
    try {
      return await registerExtensionUser(preferences.apiKey);
    } catch (error) {
      if (!(error instanceof RegistrationError) || error.status !== 401) throw error;
    }
  }
  return registerExtensionUser();
}

export async function fetchQuota(apiKey: string): Promise<QuotaInfo> {
  const response = await fetch(`${BACKEND_URL}/api/quota`, {
    credentials: 'include',
    headers: { 'x-api-key': apiKey },
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || typeof data !== 'object' || data === null || !('quota' in data)) {
    throw new Error('Could not read the remote AI quota');
  }
  const parsed = z.object({
    remaining: z.number().int().min(0),
    limit: z.number().int().positive(),
    resetAt: z.string(),
    credits: z.number().int().nonnegative().optional(),
  }).safeParse(data.quota);
  if (!parsed.success) throw new Error('The backend returned an invalid quota');
  return parsed.data;
}
