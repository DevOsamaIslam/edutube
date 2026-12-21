import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Box, Typography, Paper, CircularProgress, Button } from '@mui/material';
import { transcriptService } from '../services/TranscriptService';
import { youtubeService, type YouTubeEvent } from '../services/YouTubeService';
import { z } from 'zod';

interface Question {
  id: string;
  text: string;
  timestamp: number;
}

const QuestionSchema = z.object({
  id: z.string(),
  text: z.string(),
  timestamp: z.number(),
});

const PLAYER_SELECTOR = '.html5-video-player';

export const Overlay: React.FC = () => {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastTrigger, setLastTrigger] = useState<number>(0);
  const [playerEl, setPlayerEl] = useState<Element | null>(null);

  const TRIGGER_INTERVAL_MS = 3 * 60 * 1000; // 3 minutes

  // Track the video player element and re-find it when YouTube re-renders.
  useEffect(() => {
    const findPlayer = () => {
      const player = document.querySelector(PLAYER_SELECTOR);
      setPlayerEl((prev) => (prev === player ? prev : player));
    };
    findPlayer();
    // YouTube is a SPA — the player is swapped/re-rendered on navigation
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

  const generateQuestionsFromTranscript = useCallback(async (transcriptText: string, vidId: string) => {
    setLoading(true);
    try {
      // Placeholder for LLM-based question generation.
      // In production, this would call the Docker Llama container via HTTP API.
      const mockQuestions: Question[] = [
        { id: `q-${vidId}-1`, text: `What is the main topic discussed in this video?`, timestamp: Date.now() },
        { id: `q-${vidId}-2`, text: `Can you summarize the key points from the transcript?`, timestamp: Date.now() + 1000 },
        { id: `q-${vidId}-3`, text: `What actionable advice was shared in the video?`, timestamp: Date.now() + 2000 },
      ];

      const validated = mockQuestions.map((q) => QuestionSchema.parse(q));
      setQuestions((prev) => [...prev, ...validated]);
    } catch (err) {
      console.error('Failed to generate questions:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleVideoFinished = useCallback((event: YouTubeEvent) => {
    if (!event.videoId) return;
    const vidId = event.videoId;
    const now = Date.now();
    if (now - lastTrigger < TRIGGER_INTERVAL_MS) return;

    setLastTrigger(now);

    // Fetch transcript and generate questions.
    // Even if the transcript fetch fails, the overlay still appears with
    // fallback questions so the quiz is never silently skipped.
    const showQuestions = (text: string) => {
      generateQuestionsFromTranscript(text, vidId);
    };

    transcriptService.getTranscript(vidId)
      .then((result) => {
        showQuestions(result.fullText);
      })
      .catch((err) => {
        console.error('Transcript fetch failed:', err?.message ?? err);
        showQuestions('');
      });
  }, [lastTrigger, generateQuestionsFromTranscript]);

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

  // The overlay is rendered inside the video player so it covers the
  // player exactly rather than the whole page.
  if (!playerEl) {
    return null;
  }

  return createPortal(
    <Box
      sx={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        backgroundColor: 'rgba(0,0,0,0.75)',
        zIndex: 2147483647,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 'inherit',
        overflow: 'hidden',
      }}
    >
      <Paper elevation={4} sx={{ p: 3, m: 2, width: '100%', maxWidth: 560, maxHeight: '100%', display: 'flex', flexDirection: 'column', color: 'black', backgroundColor: 'white' }}>
        <Typography variant="h6" gutterBottom noWrap>
          🎓 Video Questions
        </Typography>
        {loading ? (
          <Box sx={{ textAlign: 'center', my: 3 }}>
            <CircularProgress />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Generating questions from transcript...
            </Typography>
          </Box>
        ) : (
          <Box sx={{ flex: 1, overflowY: 'auto', py: 0.5 }}>
            {questions.map((q) => (
              <Paper key={q.id} elevation={1} sx={{ p: 2, mb: 1, borderLeft: '4px solid #1976d2' }}>
                <Typography variant="body1" component="p">
                  {q.text}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Question at {new Date(q.timestamp).toLocaleTimeString()}
                </Typography>
              </Paper>
            ))}
          </Box>
        )}
        <Box sx={{ mt: 2, display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="outlined" size="small" onClick={() => setQuestions([])}>
            Close
          </Button>
        </Box>
      </Paper>
    </Box>,
    playerEl
  );
};
export default Overlay;
