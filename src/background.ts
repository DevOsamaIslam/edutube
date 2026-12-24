import {
  BACKEND_CHAT_MESSAGE,
  BACKEND_QUIZ_MESSAGE,
  BACKEND_QUOTA_MESSAGE,
  BACKEND_QUOTA_UPDATED_MESSAGE,
  BACKEND_REGISTER_MESSAGE,
  type BackendChatMessage,
  type BackendChatRequest,
  type BackendChatResponse,
  type BackendQuotaResponse,
  type BackendRegisterResponse,
  type BackendQuizRequest,
  type BackendQuizResponse,
  type QuotaInfo,
} from './services/backend-contract';
import { BACKEND_URL } from './services/backend-config';
import {
  ensureExtensionRegistration,
  fetchQuota,
  registerExtensionUser,
  type RegistrationResult,
} from './services/InstallationService';
import { getPreferences } from './services/PreferencesService';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Could not reach the backend';
}

let registrationPromise: Promise<RegistrationResult> | undefined;

function ensureRegistration(): Promise<RegistrationResult> {
  if (!registrationPromise) {
    registrationPromise = ensureExtensionRegistration().catch((error) => {
      registrationPromise = undefined;
      throw error;
    });
  }
  return registrationPromise;
}

async function apiKey(): Promise<string> {
  await ensureRegistration();
  const key = (await getPreferences()).apiKey;
  if (!key) throw new Error('No API key is registered. Reinstall or open Preferences to add one.');
  return key;
}

function publishQuota(quota: QuotaInfo | undefined): void {
  if (!quota) return;
  void Promise.resolve(chrome.runtime.sendMessage({ type: BACKEND_QUOTA_UPDATED_MESSAGE, quota }))
    .catch(() => undefined);
}

function isChatMessage(value: unknown): value is BackendChatMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<BackendChatMessage>;
  return ['system', 'user', 'assistant'].includes(message.role || '') &&
    typeof message.content === 'string' &&
    message.content.length > 0 &&
    message.content.length <= 16_000;
}

async function handleChat(request: BackendChatRequest): Promise<BackendChatResponse> {
  if (!Array.isArray(request.messages) || request.messages.length === 0 ||
      request.messages.length > 20 || !request.messages.every(isChatMessage)) {
    return { ok: false, error: 'Invalid chat messages' };
  }
  const maxTokens = request.maxTokens ?? 512;
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 4096) {
    return { ok: false, error: 'Invalid maxTokens value' };
  }

  try {
    const response = await fetch(`${BACKEND_URL}/api/chat`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': await apiKey(),
      },
      body: JSON.stringify({ messages: request.messages, max_tokens: maxTokens }),
    });
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        ok: false,
        error: response.status === 401
          ? 'The backend rejected this API key. Check it in Preferences.'
          : `Backend request failed (${response.status})`,
      };
    }
    const content = (data as {
      choices?: Array<{ message?: { content?: unknown } }>;
    } | null)?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.length === 0) {
      return { ok: false, error: 'The backend returned no text response' };
    }
    return { ok: true, content };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

async function handleQuiz(request: BackendQuizRequest): Promise<BackendQuizResponse> {
  if (typeof request.transcript !== 'string' || !request.transcript.trim() ||
      request.transcript.length > 60_000 ||
      !Number.isInteger(request.numberOfQuestions) ||
      request.numberOfQuestions < 1 || request.numberOfQuestions > 10 ||
      typeof request.language !== 'string' || !request.language.trim() ||
      !request.schema || typeof request.schema !== 'object' || Array.isArray(request.schema)) {
    return { ok: false, error: 'Invalid quiz request' };
  }

  try {
    const response = await fetch(`${BACKEND_URL}/api/quiz`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': await apiKey(),
      },
      body: JSON.stringify({
        transcript: request.transcript,
        numberOfQuestions: request.numberOfQuestions,
        language: request.language,
        schema: request.schema,
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const quota = data && typeof data === 'object' && 'quota' in data
        ? data.quota as QuotaInfo : undefined;
      publishQuota(quota);
      return {
        ok: false,
        error: response.status === 401
          ? 'The backend rejected this API key. Check it in Preferences.'
          : response.status === 429 && quota
            ? `Daily quiz quota reached. ${quota.remaining}/${quota.limit} remaining.`
            : `Backend quiz request failed (${response.status})`,
      };
    }
    if (!data || typeof data !== 'object' || !data.metadata || !Array.isArray(data.questions)) {
      return { ok: false, error: 'The backend returned an invalid quiz response' };
    }
    const quota = 'quota' in data ? data.quota as QuotaInfo : undefined;
    publishQuota(quota);
    return { ok: true, metadata: data.metadata, questions: data.questions, quota };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

async function handleRegister(request: { apiKey?: unknown }): Promise<BackendRegisterResponse> {
  try {
    const result = await registerExtensionUser(typeof request.apiKey === 'string' ? request.apiKey : undefined);
    registrationPromise = Promise.resolve(result);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

async function handleQuota(): Promise<BackendQuotaResponse> {
  try {
    return { ok: true, quota: await fetchQuota(await apiKey()) };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;
  const type = (message as { type?: unknown }).type;
  if (type === BACKEND_CHAT_MESSAGE) {
    void handleChat(message as BackendChatRequest).then(sendResponse);
    return true;
  }
  if (type === BACKEND_QUIZ_MESSAGE) {
    void handleQuiz(message as BackendQuizRequest).then(sendResponse);
    return true;
  }
  if (type === BACKEND_REGISTER_MESSAGE) {
    void handleRegister(message as { apiKey?: unknown }).then(sendResponse);
    return true;
  }
  if (type === BACKEND_QUOTA_MESSAGE) {
    void handleQuota().then(sendResponse);
    return true;
  }
  return false;
});

function registerOnLifecycle(): void {
  void ensureRegistration().catch((error) => {
    console.error('Extension registration failed:', errorMessage(error));
  });
}

chrome.runtime.onInstalled?.addListener(registerOnLifecycle);
chrome.runtime.onStartup?.addListener(registerOnLifecycle);
