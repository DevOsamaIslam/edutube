import React, { useState, useEffect, useCallback } from 'react';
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

export const Overlay: React.FC = () => {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [lastTrigger, setLastTrigger] = useState<number>(0);

  const TRIGGER_INTERVAL_MS = 3 * 60 * 1000; // 3 minutes

  const generateQuestionsFromTranscript = useCallback(async (transcriptText: string, vidId: string) => {
    setLoading(true);
    try {
      // Placeholder for LLM-based question generation
      // In production, this would call the Docker Llama container via HTTP API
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
    setVideoId(vidId);

    // Fetch transcript and generate questions
    transcriptService.getTranscript(vidId).then((result) => {
      generateQuestionsFromTranscript(result.fullText, vidId);
    }).catch((err) => {
      console.error('Transcript fetch failed:', err.message);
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

  return (
    <Box
      sx={{ position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'rgba(0,0,0,0.7)', zIndex: 2147483647, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <Paper elevation={4} sx={{ p: 4, maxWidth: 600, color: 'black', backgroundColor: 'white' }}>
        <Typography variant="h6" gutterBottom>
          🎓 Video Questions
        </Typography>
        {loading ? (
          <Box sx={{ textAlign: 'center', my: 2 }}>
            <CircularProgress />
            <Typography variant="body2" color="text.secondary">
              Generating questions from transcript...
            </Typography>
          </Box>
        ) : (
          <Box sx={{ maxHeight: 400, overflowY: 'auto' }}>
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
          <Button variant="outlined" onClick={() => setQuestions([])}>
            Close
          </Button>
        </Box>
      </Paper>
    </Box>
  );
};
export default Overlay;
