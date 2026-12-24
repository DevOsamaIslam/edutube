import { z } from 'zod';
import { getPreferences, type LanguageCode } from './PreferencesService';
import { requestBackendQuiz } from './BackendService';
import { QUIZ_RESPONSE_SCHEMA } from './backend-contract';

const generatedQuestionSchema = z.object({
  type: z.enum(['true_false', 'multiple_choice']),
  prompt: z.string().min(1),
  options: z.array(z.string().min(1)).min(2).max(4),
  correctAnswer: z.string().min(1),
  info: z.string(),
});

export const QuizMetadataSchema = z.object({
  title: z.string().min(1),
  summary: z.string(),
  language: z.string().min(1),
  questionCount: z.number().int().min(1),
});

export const QuizQuestionSchema = z.object({
  id: z.string(),
  type: generatedQuestionSchema.shape.type,
  text: z.string().min(1),
  options: generatedQuestionSchema.shape.options,
  correctIndex: z.number().int().min(0),
  evidence: z.string(),
  timestamp: z.number(),
});

export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;
export type QuizMetadata = z.infer<typeof QuizMetadataSchema>;

export interface QuizGenerationResult {
  metadata: QuizMetadata;
  questions: QuizQuestion[];
}

function normalized(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function sentenceAround(text: string, index: number, length: number): string {
  const before = text.slice(0, index);
  const starts = ['. ', '? ', '! '].map((separator) => before.lastIndexOf(separator));
  const lastStart = Math.max(...starts);
  const start = lastStart >= 0 ? lastStart + 2 : 0;
  const after = text.slice(index + length);
  const ends = ['. ', '? ', '! '].map((separator) => after.indexOf(separator))
    .filter((position) => position >= 0);
  const end = ends.length > 0 ? index + length + Math.min(...ends) + 1 : text.length;
  return text.slice(start, end).trim();
}

/** Return only text that occurs verbatim in the transcript. */
export function exactTranscriptQuote(
  transcriptText: string,
  info: string,
  correctAnswer: string,
): string {
  const transcript = normalized(transcriptText);
  if (!transcript) return '';
  const generated = normalized(info);
  const withoutPrefix = generated.replace(
    /^(?:the\s+)?(?:transcript|video|speaker)\s+(?:says|states|mentions|discusses|recommends)\s*[:\-–—]?\s*/i,
    '',
  ).replace(/^["“']|["”']$/g, '');
  const candidates = [...new Set([generated, withoutPrefix].filter(Boolean))];
  for (const candidate of candidates) {
    for (const variant of [candidate, candidate.replace(/[.!?]$/, '')]) {
      if (!variant) continue;
      const index = transcript.toLowerCase().indexOf(variant.toLowerCase());
      if (index >= 0) {
        const quote = transcript.slice(index, index + variant.length);
        return /\s/.test(quote) ? quote : sentenceAround(transcript, index, variant.length);
      }
    }
  }

  const answer = normalized(correctAnswer);
  if (!answer) return '';
  const answerIndex = transcript.toLowerCase().indexOf(answer.toLowerCase());
  return answerIndex >= 0 ? sentenceAround(transcript, answerIndex, answer.length) : '';
}

/** Generate a schema-valid quiz from an untrusted video transcript. */
export async function generateQuizQuestions(
  transcriptText: string,
  language: LanguageCode,
  videoId: string,
  numberOfQuestions = 3,
): Promise<QuizGenerationResult> {
  const preferences = await getPreferences();
  const response = preferences.aiMode === 'local'
    ? await (await import('./LocalQuizGenerationService')).generateLocalQuiz(
      transcriptText,
      language,
      numberOfQuestions,
    )
    : await requestBackendQuiz(
      transcriptText,
      numberOfQuestions,
      QUIZ_RESPONSE_SCHEMA,
      language,
    );
  const parsed = z.object({
    metadata: QuizMetadataSchema,
    questions: z.array(generatedQuestionSchema),
  }).parse(response);

  if (parsed.metadata.questionCount !== numberOfQuestions ||
      parsed.questions.length !== numberOfQuestions) {
    throw new Error('The backend returned the wrong number of questions');
  }

  const now = Date.now();
  const questions = parsed.questions.map((question, index) => {
    const correctIndex = question.options.findIndex((option) =>
      option.trim().toLowerCase() === question.correctAnswer.trim().toLowerCase());
    if (correctIndex < 0 ||
        (question.type === 'true_false' && question.options.length !== 2)) {
      throw new Error('The backend returned an invalid correct answer');
    }
    return QuizQuestionSchema.parse({
      id: `q-${videoId}-${index + 1}`,
      type: question.type,
      text: question.prompt,
      options: question.options,
      correctIndex,
      evidence: exactTranscriptQuote(transcriptText, question.info, question.correctAnswer),
      timestamp: now + index * 1000,
    });
  });

  return { metadata: parsed.metadata, questions };
}
