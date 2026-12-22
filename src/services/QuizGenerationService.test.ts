import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateQuizQuestions } from './QuizGenerationService';
import { requestBackendQuiz } from './BackendService';
import { QUIZ_RESPONSE_SCHEMA } from './backend-contract';

vi.mock('./BackendService', () => ({ requestBackendQuiz: vi.fn() }));

const mockRequest = requestBackendQuiz as ReturnType<typeof vi.fn>;
const metadata = {
  title: 'Science quiz',
  summary: 'Questions about the transcript.',
  language: 'en',
  questionCount: 3,
};
const generatedQuestions = [
  {
    type: 'multiple_choice',
    prompt: 'What is the topic?',
    options: ['Science', 'Cooking', 'Sports'],
    correctAnswer: 'Science',
    info: 'The transcript discusses science.',
  },
  {
    type: 'true_false',
    prompt: 'The video is about science.',
    options: ['True', 'False'],
    correctAnswer: 'True',
    info: 'The transcript discusses science.',
  },
  {
    type: 'multiple_choice',
    prompt: 'What should viewers do?',
    options: ['Learn', 'Sleep', 'Leave'],
    correctAnswer: 'Learn',
    info: 'The transcript recommends learning.',
  },
];
const backendResponse = { metadata, questions: generatedQuestions };

beforeEach(() => {
  mockRequest.mockReset();
});

describe('generateQuizQuestions', () => {
  it('sends the structured request and maps the schema response', async () => {
    mockRequest.mockResolvedValue(backendResponse);

    const result = await generateQuizQuestions('Science transcript', 'en', 'video-id');

    expect(result.metadata).toEqual(metadata);
    expect(result.questions).toHaveLength(3);
    expect(result.questions[0]).toMatchObject({
      id: 'q-video-id-1',
      text: 'What is the topic?',
      correctIndex: 0,
      evidence: 'The transcript discusses science.',
    });
    expect(mockRequest).toHaveBeenCalledWith(
      'Science transcript',
      3,
      QUIZ_RESPONSE_SCHEMA,
      'en',
    );
  });

  it('maps correctAnswer case-insensitively', async () => {
    mockRequest.mockResolvedValue({
      ...backendResponse,
      questions: [{ ...generatedQuestions[0], correctAnswer: 'science' }, ...generatedQuestions.slice(1)],
    });

    const result = await generateQuizQuestions('Transcript', 'en', 'video-id');
    expect(result.questions[0].correctIndex).toBe(0);
  });

  it('rejects the wrong number of questions', async () => {
    mockRequest.mockResolvedValue({
      ...backendResponse,
      metadata: { ...metadata, questionCount: 2 },
    });

    await expect(generateQuizQuestions('Transcript', 'en', 'video-id'))
      .rejects.toThrow('wrong number of questions');
  });

  it('rejects an answer that is not in the options', async () => {
    mockRequest.mockResolvedValue({
      ...backendResponse,
      questions: [{ ...generatedQuestions[0], correctAnswer: 'Missing' }, ...generatedQuestions.slice(1)],
    });

    await expect(generateQuizQuestions('Transcript', 'en', 'video-id'))
      .rejects.toThrow('invalid correct answer');
  });
});
