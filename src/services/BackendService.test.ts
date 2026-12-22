import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestBackendChat, requestBackendQuiz } from './BackendService';
import {
  BACKEND_CHAT_MESSAGE,
  BACKEND_QUIZ_MESSAGE,
  QUIZ_RESPONSE_SCHEMA,
  type BackendChatMessage,
} from './backend-contract';

const sendMessage = vi.fn();
const messages: BackendChatMessage[] = [{ role: 'user', content: 'Hello' }];

beforeEach(() => {
  sendMessage.mockReset();
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('requestBackendChat', () => {
  it('sends a chat request through the background worker', async () => {
    sendMessage.mockResolvedValue({ ok: true, content: 'Backend response' });

    await expect(requestBackendChat(messages)).resolves.toBe('Backend response');
    expect(sendMessage).toHaveBeenCalledWith({
      type: BACKEND_CHAT_MESSAGE,
      messages,
      maxTokens: 512,
    });
  });

  it('surfaces backend errors', async () => {
    sendMessage.mockResolvedValue({ ok: false, error: 'Backend unavailable' });

    await expect(requestBackendChat(messages)).rejects.toThrow('Backend unavailable');
  });

  it('sends the transcript, question count, language, and schema', async () => {
    const metadata = { title: 'Quiz', summary: 'Summary', language: 'en', questionCount: 3 };
    const questions = [{
      type: 'multiple_choice',
      prompt: 'Question?',
      options: ['A', 'B'],
      correctAnswer: 'A',
      info: 'Info',
    }];
    sendMessage.mockResolvedValue({ ok: true, metadata, questions });

    await expect(requestBackendQuiz('Transcript', 3, QUIZ_RESPONSE_SCHEMA, 'en'))
      .resolves.toEqual({ metadata, questions });
    expect(sendMessage).toHaveBeenCalledWith({
      type: BACKEND_QUIZ_MESSAGE,
      transcript: 'Transcript',
      numberOfQuestions: 3,
      schema: QUIZ_RESPONSE_SCHEMA,
      language: 'en',
    });
  });
});
