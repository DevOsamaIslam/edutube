import {
  BACKEND_CHAT_MESSAGE,
  BACKEND_QUIZ_MESSAGE,
  BACKEND_QUOTA_MESSAGE,
  type BackendChatMessage,
  type BackendChatResponse,
  type BackendQuizResponse,
  type QuizResponse,
} from './backend-contract';

/** Ask the extension background worker to call the VPS backend. */
export async function requestBackendChat(
  messages: BackendChatMessage[],
  maxTokens = 512,
): Promise<string> {
  let response: BackendChatResponse | undefined;
  try {
    response = await chrome.runtime.sendMessage({
      type: BACKEND_CHAT_MESSAGE,
      messages,
      maxTokens,
    }) as BackendChatResponse | undefined;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Could not contact the extension backend');
  }

  if (!response?.ok || typeof response.content !== 'string') {
    throw new Error(response?.error || 'The backend returned an invalid response');
  }
  return response.content;
}

export async function requestBackendQuiz(
  transcript: string,
  numberOfQuestions: number,
  schema: Record<string, unknown>,
  language: string,
): Promise<QuizResponse> {
  let response: BackendQuizResponse | undefined;
  try {
    response = await chrome.runtime.sendMessage({
      type: BACKEND_QUIZ_MESSAGE,
      transcript,
      numberOfQuestions,
      schema,
      language,
    }) as BackendQuizResponse | undefined;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Could not contact the extension backend');
  }

  if (!response?.ok || !response.metadata || !Array.isArray(response.questions)) {
    throw new Error(response?.error || 'The backend returned an invalid quiz response');
  }
  return { metadata: response.metadata, questions: response.questions };
}

export async function requestBackendQuota(): Promise<import('./backend-contract').QuotaInfo> {
  let response: import('./backend-contract').BackendQuotaResponse | undefined;
  try {
    response = await chrome.runtime.sendMessage({
      type: BACKEND_QUOTA_MESSAGE,
    }) as import('./backend-contract').BackendQuotaResponse | undefined;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Could not contact the extension backend');
  }
  if (!response?.ok || !response.quota) {
    throw new Error(response?.error || 'The backend returned an invalid quota');
  }
  return response.quota;
}
