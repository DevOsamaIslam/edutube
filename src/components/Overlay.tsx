import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Box, Typography, Paper, CircularProgress, Button, Chip, Fade } from '@mui/material';
import { transcriptService } from '../services/TranscriptService';
import { youtubeService, type YouTubeEvent } from '../services/YouTubeService';
import { z } from 'zod';

type QuestionType = 'true_false' | 'multiple_choice';

interface QuizQuestion {
  id: string;
  type: QuestionType;
  text: string;
  options: string[];
  correctIndex: number;
  evidence: string;
  timestamp: number;
}

const QuizQuestionSchema = z.object({
  id: z.string(),
  type: z.enum(['true_false', 'multiple_choice']),
  text: z.string(),
  options: z.array(z.string()).min(2),
  correctIndex: z.number().int().min(0),
  evidence: z.string(),
  timestamp: z.number(),
});

const PLAYER_SELECTOR = '.html5-video-player';
const TRIGGER_INTERVAL_MS = 3 * 60 * 1000; // 3 minutes

/**
 * Placeholder questions — the LLM-backed generation is still pending
 * (see docs/tracker.md). These are clearly marked as placeholders and the
 * evidence excerpt comes from the real transcript when available.
 */
function generatePlaceholderQuestions(vidId: string, transcriptText: string): QuizQuestion[] {
  const evidence = transcriptText && transcriptText.trim().length > 0
    ? transcriptText.replace(/\s+/g, ' ').trim().slice(0, 240)
    : 'The transcript for this video is unavailable, so the excerpt is unavailable.';

  const raw: QuizQuestion[] = [
    {
      id: `q-${vidId}-1`,
      type: 'multiple_choice',
      text: 'What is the main topic discussed in this video?',
      options: ['The subject discussed in this video', 'An unrelated subject', 'Another subject unrelated to the video', 'A completely different theme'],
      correctIndex: 0,
      evidence,
      timestamp: Date.now(),
    },
    {
      id: `q-${vidId}-2`,
      type: 'true_false',
      text: 'The video introduces its main topic early on.',
      options: ['True', 'False'],
      correctIndex: 0,
      evidence,
      timestamp: Date.now() + 1000,
    },
    {
      id: `q-${vidId}-3`,
      type: 'multiple_choice',
      text: 'What does this video recommend viewers do?',
      options: ['Take the advice given in this video', 'Ignore the video advice', 'Act on random unrelated advice', 'Do nothing at all'],
      correctIndex: 0,
      evidence,
      timestamp: Date.now() + 2000,
    },
  ];

  return raw.map((q) => QuizQuestionSchema.parse(q));
}

class OverlayErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error: unknown) { console.error('Overlay crashed:', error); }
  render() { return this.state.hasError ? null : this.props.children; }
}

export const Overlay: React.FC = () => {
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [index, setIndex] = useState(0);
  // answers[j] = selected option index for question j, null = skipped/unanswered
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [loading, setLoading] = useState(false);
  const [playerEl, setPlayerEl] = useState<Element | null>(null);
  const [lastTrigger, setLastTrigger] = useState<number>(0);
  const [currentTranscript, setCurrentTranscript] = useState<string>('');
  const currentVideoIdRef = useRef<string | null>(null);

  // Track the video player element and re-find it when YouTube re-renders.
  useEffect(() => {
    const findPlayer = () => {
      const player = document.querySelector(PLAYER_SELECTOR);
      setPlayerEl((prev) => (prev === player ? prev : player));
    };
    findPlayer();
    const observer = new MutationObserver(findPlayer);
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
    const interval = setInterval(findPlayer, 1000);
    return () => {
      observer.disconnect();
      clearInterval(interval);
    };
  }, []);

  const resetQuiz = useCallback(() => {
    setQuestions([]);
    setIndex(0);
    setAnswers([]);
    setLastTrigger(0);
    setCurrentTranscript('');
    currentVideoIdRef.current = null;
  }, []);

  const showQuestions = useCallback((text: string, vidId: string) => {
    setCurrentTranscript(text);
    currentVideoIdRef.current = vidId;
    setQuestions(generatePlaceholderQuestions(vidId, text));
    setIndex(0);
    setAnswers([]);
    setLoading(false);
  }, []);

  const handleVideoFinished = useCallback((event: YouTubeEvent) => {
    if (!event.videoId) return;
    const vidId = event.videoId;
    const now = Date.now();
    if (now - lastTrigger < TRIGGER_INTERVAL_MS) return;

    setLastTrigger(now);
    setLoading(true);
    setQuestions([]);
    setIndex(0);
    setAnswers([]);

    // Even if the transcript fetch fails, the overlay still appears with
    // fallback questions so the quiz is never silently skipped.
    transcriptService.getTranscript(vidId)
      .then((result) => {
        showQuestions(result.fullText, vidId);
      })
      .catch((err) => {
        console.error('Transcript fetch failed:', err?.message ?? err);
        showQuestions('', vidId);
      });
  }, [lastTrigger, showQuestions]);

  useEffect(() => {
    youtubeService.on('finished', handleVideoFinished);
    youtubeService.on('ended', handleVideoFinished);
    return () => {
      youtubeService.off('finished', handleVideoFinished);
      youtubeService.off('ended', handleVideoFinished);
    };
  }, [handleVideoFinished]);

  if (!questions.length && !loading) {
    return null;
  }

  // The overlay is rendered inside the video player so it covers the player
  // exactly rather than the whole page.
  if (!playerEl) {
    return null;
  }

  const total = questions.length;
  const isFinished = index >= total;
  const question = isFinished ? null : questions[index];
  const answered = answers[index] !== undefined;
  const isLast = index === total - 1;
  const correctCount = answers.reduce((acc: number, a, i) => acc + (a !== null && a === questions[i]?.correctIndex ? 1 : 0), 0);

  const recordAnswer = (value: number | null) => {
    setAnswers((prev) => {
      if (prev[index] !== undefined) return prev;
      const next = [...prev];
      next[index] = value;
      return next;
    });
  };

  const advance = () => {
    if (index < total - 1) {
      setIndex(index + 1);
    } else {
      setIndex(total); // finished
    }
  };

  const handleSelect = (i: number) => {
    if (answers[index] !== undefined) return;
    recordAnswer(i);
  };

  const handleSkip = () => {
    recordAnswer(null);
    advance();
  };

  const handleNext = () => {
    if (answers[index] === undefined) return;
    advance();
  };

  const handleClose = () => {
    resetQuiz();
  };

  const handleRestart = () => {
    const vidId = currentVideoIdRef.current;
    if (!vidId) {
      handleClose();
      return;
    }
    setQuestions(generatePlaceholderQuestions(vidId, currentTranscript));
    setIndex(0);
    setAnswers([]);
    setLoading(false);
  };

  return createPortal(
    <Box
      role="dialog"
      aria-modal="true"
      aria-label="Video questions"
      sx={{
        position: 'absolute',
        inset: 0,
        backgroundColor: 'rgba(0,0,0,0.78)',
        zIndex: 2147483647,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'auto',
        borderRadius: 'inherit',
      }}
    >
      <OverlayErrorBoundary>
        <Paper
          elevation={4}
          sx={{
            m: 'auto',
            p: { xs: 2, sm: 3 },
            width: '100%',
            maxWidth: 560,
            maxHeight: '100%',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            color: 'black',
            backgroundColor: 'white',
          }}
        >
          {/* Header */}
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1.5, flexShrink: 0 }}>
            <Typography variant="h6" noWrap sx={{ flex: '1 1 auto', minWidth: 0 }}>
              🎓 Video Questions
            </Typography>
            <Chip size="small" variant="outlined" label="Placeholder" sx={{ flexShrink: 0, border: '1px solid #d1d5db', color: '#6b7280' }} />
            {!loading && (
              <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                {isFinished ? `${total}/${total}` : `${Math.min(index + 1, total)}/${total}`}
              </Typography>
            )}
          </Box>

          {loading ? (
            <Box sx={{ textAlign: 'center', my: 4, flexShrink: 0 }}>
              <CircularProgress />
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                Generating questions from transcript...
              </Typography>
            </Box>
          ) : isFinished ? (
            /* Score screen */
            <Box
              key={`score-${questions[0]?.id ?? 'score'}`}
              sx={{ animation: 'fadeSlideIn 0.25s ease', '@keyframes fadeSlideIn': { from: { opacity: 0, transform: 'translateY(10px)' }, to: { opacity: 1, transform: 'none' } }, textAlign: 'center' }}
            >
              <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>
                🏆 Quiz complete
              </Typography>
              <Typography variant="h6" sx={{ color: 'text.secondary', fontWeight: 700, mb: 2, lineHeight: 1.3 }}>
                Score: {correctCount} / {total}
                <Typography component="span" variant="body2" color="text.secondary">
                  {'  '}({Math.round((correctCount / Math.max(total, 1)) * 100)}%)
                </Typography>
              </Typography>
              <Box sx={{ maxHeight: 200, overflowY: 'auto', textAlign: 'left', pr: 0.5 }}>
                {questions.map((q, i) => {
                  const a = answers[i];
                  const isRight = a !== null && a !== undefined && a === q.correctIndex;
                  return (
                    <Box
                      key={q.id}
                      sx={{
                        display: 'flex',
                        gap: 1.5,
                        alignItems: 'flex-start',
                        p: 1.25,
                        mb: 1,
                        borderRadius: 1,
                        backgroundColor: isRight ? '#ecfdf5' : a === null || a === undefined ? '#fffbeb' : '#fef2f2',
                      }}
                    >
                      <Typography component="span" sx={{ fontWeight: 800, fontSize: 18, lineHeight: 1.4 }}>
                        {isRight ? '✓' : a === null || a === undefined ? '⏭️' : '✗'}
                      </Typography>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" noWrap>
                          {q.text}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {isRight ? 'Correct' : a === null || a === undefined ? 'Skipped' : 'Wrong'}
                        </Typography>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
              <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', mt: 2, flexShrink: 0 }}>
                <Button variant="contained" size="small" onClick={handleRestart}>
                  Restart
                </Button>
                <Button variant="outlined" size="small" onClick={handleClose}>
                  Close
                </Button>
              </Box>
            </Box>
          ) : question ? (
            <Fade in timeout={250} key={`q-${index}-${questions[0]?.id ?? 'q'}`}>
              <Box sx={{ animation: 'none', maxHeight: '100%', display: 'flex', flexDirection: 'column', overflow: 'auto', py: 0.5 }}>
                <Typography variant="body1" sx={{ fontWeight: 700, mb: 2, lineHeight: 1.45 }}>
                  {question?.text}
                </Typography>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {question?.options.map((opt, i) => {
                    const isSelected = answers[index] === i;
                    const isCorrect = i === question.correctIndex;
                    const wrong = answered && !isCorrect && isSelected;

                    const borderColor = answered && isCorrect ? '#16a34a' : wrong ? '#dc2626' : '#d1d5db';
                    const bgColor = answered && isCorrect ? '#dcfce7' : wrong ? '#fee2e2' : '#fafafa';

                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => handleSelect(i)}
                        disabled={answered}
                        aria-pressed={isSelected}
                        style={{
                          display: 'block',
                          width: '100%',
                          textAlign: 'left',
                          padding: '9px 12px',
                          borderRadius: 8,
                          border: `2px solid ${borderColor}`,
                          backgroundColor: bgColor,
                          color: '#111827',
                          fontSize: 14,
                          fontWeight: 500,
                          cursor: answered ? 'default' : 'pointer',
                          transition: 'background-color 0.15s ease, border-color 0.15s ease',
                        }}
                      >
                        {(answered && isCorrect) || (answered && isSelected && !isCorrect) ? (isCorrect ? '✓ ' : '✗ ') : ''}
                        {opt}
                      </button>
                    );
                  })}
                </Box>

                {answered && answers[index] === question.correctIndex ? (
                  <Typography sx={{ color: '#15803d', fontWeight: 700, mt: 1.5, flexShrink: 0 }}>
                    ✓ Correct!
                  </Typography>
                ) : answered && answers[index] !== null && answers[index] !== undefined ? (
                  <Typography sx={{ color: '#b91c1c', fontWeight: 700, mt: 1.5, flexShrink: 0 }}>
                    ✗ Not quite — the correct answer is highlighted.
                  </Typography>
                ) : null}

                {answered && answers[index] !== null && answers[index] !== undefined && answers[index] !== question.correctIndex && (
                  <Box
                    sx={{
                      mt: 1.5,
                      p: 1.5,
                      borderLeft: '5px solid #f59e0b',
                      backgroundColor: '#fef3c7',
                      borderRadius: 1,
                      flexShrink: 0,
                    }}
                  >
                    <Typography
                      variant="caption"
                      sx={{ display: 'block', color: '#92400e', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', mb: 0.5 }}
                    >
                      What the video said
                    </Typography>
                    <Typography variant="body2" sx={{ color: '#78350f', fontStyle: 'italic', lineHeight: 1.4 }}>
                      “{question.evidence}”
                    </Typography>
                  </Box>
                )}

                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 2, flexShrink: 0 }}>
                  <Button variant="text" size="small" color="inherit" onClick={handleClose}>
                    Close
                  </Button>
                  {!answered ? (
                    <Button size="small" variant="outlined" onClick={handleSkip}>
                      Skip →
                    </Button>
                  ) : (
                    <Button size="small" variant="contained" onClick={handleNext}>
                      {isLast ? 'See score' : 'Next →'}
                    </Button>
                  )}
              </Box>
              </Box>
            </Fade>
          ) : null}
        </Paper>
      </OverlayErrorBoundary>
    </Box>,
    playerEl
  );
};
export default Overlay;
