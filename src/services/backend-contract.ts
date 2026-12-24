export const BACKEND_CHAT_MESSAGE = 'edutube:backend-chat';
export const BACKEND_QUIZ_MESSAGE = 'edutube:backend-quiz';
export const BACKEND_REGISTER_MESSAGE = 'edutube:backend-register';
export const BACKEND_QUOTA_MESSAGE = 'edutube:backend-quota';
export const BACKEND_QUOTA_UPDATED_MESSAGE = 'edutube:quota-updated';

export interface BackendChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface QuotaInfo {
  remaining: number;
  limit: number;
  resetAt: string;
  credits?: number;
}

export interface BackendRegisterRequest {
  type: typeof BACKEND_REGISTER_MESSAGE;
  apiKey?: string;
}

export interface BackendRegisterResponse {
  ok: boolean;
  apiKey?: string;
  persistentToken?: string;
  quota?: QuotaInfo;
  error?: string;
}

export interface BackendQuotaResponse {
  ok: boolean;
  quota?: QuotaInfo;
  error?: string;
}

export interface BackendChatRequest {
  type: typeof BACKEND_CHAT_MESSAGE;
  messages: BackendChatMessage[];
  maxTokens?: number;
}

export interface BackendChatResponse {
  ok: boolean;
  content?: string;
  quota?: QuotaInfo;
  error?: string;
}

export interface QuizMetadata {
  title: string;
  summary: string;
  language: string;
  questionCount: number;
}

export interface QuizQuestionPayload {
  type: 'true_false' | 'multiple_choice';
  prompt: string;
  options: string[];
  correctAnswer: string;
  info: string;
}

export interface QuizResponse {
  metadata: QuizMetadata;
  questions: QuizQuestionPayload[];
}

export interface BackendQuizRequest {
  type: typeof BACKEND_QUIZ_MESSAGE;
  transcript: string;
  numberOfQuestions: number;
  language: string;
  schema: Record<string, unknown>;
}

export interface BackendQuizResponse {
  ok: boolean;
  metadata?: QuizMetadata;
  questions?: QuizQuestionPayload[];
  quota?: QuotaInfo;
  error?: string;
}

/** JSON Schema sent to the backend so the AI knows the required response shape. */
export const QUIZ_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['metadata', 'questions'],
  properties: {
    metadata: {
      type: 'object',
      required: ['title', 'summary', 'language', 'questionCount'],
      properties: {
        title: { type: 'string' },
        summary: { type: 'string' },
        language: { type: 'string' },
        questionCount: { type: 'number', minimum: 1 },
      },
    },
    questions: {
      type: 'array',
      minItems: 1,
      maxItems: 10,
      items: {
        type: 'object',
        required: ['type', 'prompt', 'options', 'correctAnswer', 'info'],
        properties: {
          type: { enum: ['multiple_choice', 'true_false'] },
          prompt: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            maxItems: 4,
          },
          correctAnswer: { type: 'string' },
          info: {
            type: 'string',
            description: 'A verbatim quote from the transcript that supports the correct answer; no preface or paraphrase.',
          },
        },
      },
    },
  },
};
