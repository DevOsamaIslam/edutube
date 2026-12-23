import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateLocalQuiz } from './LocalQuizGenerationService';

const mocks = vi.hoisted(() => ({
  detectWebGPU: vi.fn(),
  load: vi.fn(),
  generate: vi.fn(),
}));

vi.mock('../ai/ai-runtime', () => ({
  AIRuntime: class {
    static detectWebGPU = mocks.detectWebGPU;
    load = mocks.load;
    generate = mocks.generate;
  },
}));

vi.mock('../ai/backends/registry', () => ({
  defaultModelForMode: vi.fn(() => 'cpu-model'),
}));

const response = {
  metadata: { title: 'Quiz', summary: 'Summary', language: 'en', questionCount: 1 },
  questions: [{
    type: 'true_false',
    prompt: 'Is this a science transcript?',
    options: ['True', 'False'],
    correctAnswer: 'True',
    info: 'The transcript discusses cells.',
  }],
};

beforeEach(() => {
  mocks.detectWebGPU.mockReset().mockResolvedValue({ supported: false });
  mocks.load.mockReset().mockResolvedValue({ mode: 'cpu', fromCache: false });
  mocks.generate.mockReset().mockResolvedValue(JSON.stringify(response));
});

describe('LocalQuizGenerationService', () => {
  it('loads once for concurrent quizzes and returns parsed local JSON', async () => {
    const [first, second] = await Promise.all([
      generateLocalQuiz('Cells produce energy.', 'en', 1),
      generateLocalQuiz('Cells produce energy.', 'en', 1),
    ]);

    expect(mocks.load).toHaveBeenCalledTimes(1);
    expect(mocks.load).toHaveBeenCalledWith('cpu', 'cpu-model');
    expect(mocks.generate).toHaveBeenCalledTimes(2);
    expect(first).toEqual(response);
    expect(second).toEqual(response);
  });
});
