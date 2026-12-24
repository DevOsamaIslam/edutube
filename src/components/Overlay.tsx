import React, { useState, useEffect, useCallback, useRef } from "react"
import { createPortal } from "react-dom"
import {
  Box,
  Typography,
  Paper,
  CircularProgress,
  Button,
  Chip,
  Fade,
} from "@mui/material"
import { transcriptService } from "../services/TranscriptService"
import { youtubeService, type YouTubeEvent } from "../services/YouTubeService"
import { getQuizCopy } from "../quizCopy"
import {
  getPreferences,
  subscribeToPreferences,
  type AiMode,
  type LanguageCode,
} from "../services/PreferencesService"
import {
  generateQuizQuestions,
  QuizQuestionSchema,
  type QuizMetadata,
  type QuizQuestion,
  type QuizGenerationResult,
} from "../services/QuizGenerationService"

const PLAYER_SELECTOR = ".html5-video-player"
const TRIGGER_INTERVAL_MS = 3 * 60 * 1000 // 3 minutes
export const QUIZ_PRE_GENERATION_LEAD_SECONDS = 20
const QUIZ_QUESTION_COUNT = 3
const BASE_FONT_SIZE = 18
const REFERENCE_PLAYER_WIDTH = 960
const REFERENCE_PLAYER_HEIGHT = 540
const MIN_FONT_SCALE = 0.8
const MAX_FONT_SCALE = 2

/** Scale text from the player's visible dimensions, not the browser viewport. */
export function getQuizFontScale(width: number, height: number): number {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    return 1
  const scale = Math.min(
    width / REFERENCE_PLAYER_WIDTH,
    height / REFERENCE_PLAYER_HEIGHT,
  )
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, scale))
}

interface QuizPreparation {
  transcript: string
  result: QuizGenerationResult | null
}

/**
 * Fallback questions used when the backend cannot generate a quiz. The
 * evidence excerpt still comes from the real transcript when available.
 */
export function generatePlaceholderQuestions(
  vidId: string,
  transcriptText: string,
  language: LanguageCode = "en",
): QuizQuestion[] {
  const copy = getQuizCopy(language)
  const evidence =
    transcriptText && transcriptText.trim().length > 0
      ? transcriptText.replace(/\s+/g, " ").trim().slice(0, 240)
      : copy.unavailableEvidence

  const raw: QuizQuestion[] = [
    {
      id: `q-${vidId}-1`,
      type: "multiple_choice",
      text: copy.topicQuestion,
      options: [...copy.topicOptions],
      correctIndex: 0,
      evidence,
      timestamp: Date.now(),
    },
    {
      id: `q-${vidId}-2`,
      type: "true_false",
      text: copy.earlyQuestion,
      options: [...copy.trueFalseOptions],
      correctIndex: 0,
      evidence,
      timestamp: Date.now() + 1000,
    },
    {
      id: `q-${vidId}-3`,
      type: "multiple_choice",
      text: copy.recommendationQuestion,
      options: [...copy.recommendationOptions],
      correctIndex: 0,
      evidence,
      timestamp: Date.now() + 2000,
    },
  ]

  return raw.map((q) => QuizQuestionSchema.parse(q))
}

class OverlayErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  componentDidCatch(error: unknown) {
    console.error("Overlay crashed:", error)
  }
  render() {
    return this.state.hasError ? null : this.props.children
  }
}

export const Overlay: React.FC = () => {
  const [questions, setQuestions] = useState<QuizQuestion[]>([])
  const [quizMetadata, setQuizMetadata] = useState<QuizMetadata | null>(null)
  const [usingFallback, setUsingFallback] = useState(false)
  const [index, setIndex] = useState(0)
  // answers[j] = selected option index for question j, null = skipped/unanswered
  const [answers, setAnswers] = useState<(number | null)[]>([])
  const [loading, setLoading] = useState(false)
  const [playerEl, setPlayerEl] = useState<Element | null>(null)
  const [fontScale, setFontScale] = useState(1)
  const currentVideoIdRef = useRef<string | null>(null)
  const quizLanguageRef = useRef<LanguageCode>("en")
  const aiModeRef = useRef<AiMode>("remote")
  const lastTriggerRef = useRef(0)
  const displayRequestRef = useRef(0)
  const prefetchKeysRef = useRef(new Set<string>())
  const quizPreparationsRef = useRef(
    new Map<string, Promise<QuizPreparation>>(),
  )

  useEffect(() => {
    let active = true
    void getPreferences().then((preferences) => {
      if (active) {
        quizLanguageRef.current = preferences.quizLanguage
        aiModeRef.current = preferences.aiMode
      }
    })
    const unsubscribe = subscribeToPreferences((preferences) => {
      quizLanguageRef.current = preferences.quizLanguage
      aiModeRef.current = preferences.aiMode
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  // Track the video player element and re-find it when YouTube re-renders.
  useEffect(() => {
    const findPlayer = () => {
      const player = document.querySelector(PLAYER_SELECTOR)
      setPlayerEl((prev) => (prev === player ? prev : player))
    }
    findPlayer()
    const observer = new MutationObserver(findPlayer)
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true })
    }
    const interval = setInterval(findPlayer, 1000)
    return () => {
      observer.disconnect()
      clearInterval(interval)
    }
  }, [])

  // An absolutely positioned portal needs a positioned containing block.
  // YouTube normally provides this, but ensure it when its CSS has not loaded.
  useEffect(() => {
    if (!(playerEl instanceof HTMLElement)) return
    const player = playerEl
    const previousPosition = player.style.position
    if (window.getComputedStyle(player).position === "static") {
      player.style.position = "relative"
    }
    return () => {
      player.style.position = previousPosition
    }
  }, [playerEl])

  // Theatre mode changes the player's box without changing the browser viewport.
  // Observe the player itself so typography follows those layout changes.
  useEffect(() => {
    if (!(playerEl instanceof HTMLElement)) return
    const player = playerEl
    const updateFontScale = () => {
      const bounds = player.getBoundingClientRect()
      setFontScale(getQuizFontScale(bounds.width, bounds.height))
    }

    updateFontScale()
    window.addEventListener("resize", updateFontScale)
    if (typeof ResizeObserver === "undefined") {
      return () => window.removeEventListener("resize", updateFontScale)
    }

    const observer = new ResizeObserver(updateFontScale)
    observer.observe(player)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", updateFontScale)
    }
  }, [playerEl])

  const resetQuiz = useCallback(() => {
    // Invalidate any pending display so a closed quiz cannot reopen itself.
    displayRequestRef.current += 1
    setQuestions([])
    setQuizMetadata(null)
    setUsingFallback(false)
    setIndex(0)
    setAnswers([])
    lastTriggerRef.current = 0
    currentVideoIdRef.current = null
  }, [])

  /**
   * Fetch and generate a quiz once per video/language. The same promise is
   * shared by background prefetching and the post-video overlay.
   */
  const prepareQuiz = useCallback(
    (vidId: string, language: LanguageCode): Promise<QuizPreparation> => {
      const key = `${vidId}:${language}:${aiModeRef.current}`
      const existing = quizPreparationsRef.current.get(key)
      if (existing) return existing

      const preparation = (async (): Promise<QuizPreparation> => {
        let transcript = ""
        try {
          const transcriptResult = await transcriptService.getTranscript(
            vidId,
            language,
          )
          transcript = transcriptResult.fullText
        } catch (err) {
          console.error(
            "Transcript fetch failed:",
            err instanceof Error ? err.message : err,
          )
        }

        if (!transcript.trim()) return { transcript, result: null }

        try {
          const result = await generateQuizQuestions(
            transcript,
            language,
            vidId,
            QUIZ_QUESTION_COUNT,
          )
          return { transcript, result }
        } catch (error) {
          console.error("Backend quiz generation failed:", error)
          return { transcript, result: null }
        }
      })()

      quizPreparationsRef.current.set(key, preparation)
      // Allow a later display request to retry an unexpectedly rejected request.
      void preparation.catch(() => {
        if (quizPreparationsRef.current.get(key) === preparation) {
          quizPreparationsRef.current.delete(key)
        }
      })
      return preparation
    },
    [],
  )

  const applyQuizPreparation = useCallback(
    (vidId: string, language: LanguageCode, preparation: QuizPreparation) => {
      if (preparation.result) {
        setQuestions(preparation.result.questions)
        setQuizMetadata(preparation.result.metadata)
        setUsingFallback(false)
      } else {
        setQuestions(
          generatePlaceholderQuestions(vidId, preparation.transcript, language),
        )
        setQuizMetadata(null)
        setUsingFallback(true)
      }
      setLoading(false)
    },
    [],
  )

  const requestQuiz = useCallback(
    (vidId: string, language: LanguageCode) => {
      const requestId = ++displayRequestRef.current
      currentVideoIdRef.current = vidId
      setLoading(true)
      setQuestions([])
      setQuizMetadata(null)
      setUsingFallback(false)
      setIndex(0)
      setAnswers([])

      void prepareQuiz(vidId, language)
        .then((preparation) => {
          if (displayRequestRef.current !== requestId) return
          applyQuizPreparation(vidId, language, preparation)
        })
        .catch((error) => {
          if (displayRequestRef.current !== requestId) return
          console.error("Quiz preparation failed:", error)
          applyQuizPreparation(vidId, language, {
            transcript: "",
            result: null,
          })
        })
    },
    [applyQuizPreparation, prepareQuiz],
  )

  const handlePlaybackProgress = useCallback(
    (event: YouTubeEvent) => {
      const vidId = event.videoId
      if (!vidId || !Number.isFinite(event.duration) || event.duration <= 0)
        return

      const remaining = event.duration - event.currentTime
      if (
        !Number.isFinite(remaining) ||
        remaining < 0 ||
        remaining > QUIZ_PRE_GENERATION_LEAD_SECONDS
      )
        return

      const language = quizLanguageRef.current
      const key = `${vidId}:${language}:${aiModeRef.current}`
      if (prefetchKeysRef.current.has(key)) return
      prefetchKeysRef.current.add(key)

      // Do not set loading or open the dialog here: this is deliberately a
      // background request so the quiz is ready when playback ends.
      void prepareQuiz(vidId, language)
    },
    [prepareQuiz],
  )

  const handleVideoFinished = useCallback(
    (event: YouTubeEvent) => {
      if (!event.videoId) return
      const now = Date.now()
      if (
        lastTriggerRef.current !== 0 &&
        now - lastTriggerRef.current < TRIGGER_INTERVAL_MS
      )
        return

      lastTriggerRef.current = now
      requestQuiz(event.videoId, quizLanguageRef.current)
    },
    [requestQuiz],
  )

  useEffect(() => {
    youtubeService.on("finished", handleVideoFinished)
    youtubeService.on("ended", handleVideoFinished)
    youtubeService.on("timeupdate", handlePlaybackProgress)
    youtubeService.on("seek", handlePlaybackProgress)
    return () => {
      youtubeService.off("finished", handleVideoFinished)
      youtubeService.off("ended", handleVideoFinished)
      youtubeService.off("timeupdate", handlePlaybackProgress)
      youtubeService.off("seek", handlePlaybackProgress)
    }
  }, [handleVideoFinished, handlePlaybackProgress])

  if (!questions.length && !loading) {
    return null
  }

  // The overlay is rendered inside the video player so it covers the player
  // exactly rather than the whole page.
  if (!playerEl) {
    return null
  }

  const total = questions.length
  const isFinished = index >= total
  const question = isFinished ? null : questions[index]
  const answered = answers[index] !== undefined
  const isLast = index === total - 1
  const correctCount = answers.reduce(
    (acc: number, a, i) =>
      acc + (a !== null && a === questions[i]?.correctIndex ? 1 : 0),
    0,
  )

  const recordAnswer = (value: number | null) => {
    setAnswers((prev) => {
      if (prev[index] !== undefined) return prev
      const next = [...prev]
      next[index] = value
      return next
    })
  }

  const advance = () => {
    if (index < total - 1) {
      setIndex(index + 1)
    } else {
      setIndex(total) // finished
    }
  }

  const handleSelect = (i: number) => {
    if (answers[index] !== undefined) return
    recordAnswer(i)
  }

  const handleSkip = () => {
    recordAnswer(null)
    advance()
  }

  const handleNext = () => {
    if (answers[index] === undefined) return
    advance()
  }

  const handleClose = () => {
    resetQuiz()
  }

  const handleRestart = () => {
    const vidId = currentVideoIdRef.current
    if (!vidId) {
      handleClose()
      return
    }
    requestQuiz(vidId, quizLanguageRef.current)
  }

  const fontSize = (multiplier = 1) =>
    `${BASE_FONT_SIZE * fontScale * multiplier}px`
  const buttonSx = { fontSize: fontSize(0.9) }

  return createPortal(
    <Box
      role="dialog"
      aria-modal="true"
      aria-label="Video questions"
      sx={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        fontSize: fontSize(),
        backgroundColor: "rgba(0,0,0,0.78)",
        zIndex: 2147483647,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "auto",
        borderRadius: "inherit",
      }}>
      <OverlayErrorBoundary>
        <Paper
          elevation={4}
          sx={{
            m: 0,
            p: `${16 * fontScale}px`,
            width: "100%",
            height: "100%",
            maxWidth: "none",
            maxHeight: "100%",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            color: "black",
            backgroundColor: "white",
          }}>
          {/* Header */}
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: `${8 * fontScale}px`,
              mb: `${12 * fontScale}px`,
              flexShrink: 0,
            }}>
            <Typography
              variant="h6"
              noWrap
              sx={{ flex: "1 1 auto", minWidth: 0, fontSize: fontSize(1.25) }}>
              🎓 {quizMetadata?.title ?? "Video Questions"}
            </Typography>
            <Chip
              size="small"
              variant="outlined"
              label={usingFallback ? "Fallback" : "AI generated"}
              sx={{
                flexShrink: 0,
                fontSize: fontSize(0.75),
                border: "1px solid #d1d5db",
                color: "#6b7280",
              }}
            />
            {!loading && (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{
                  flexShrink: 0,
                  whiteSpace: "nowrap",
                  fontSize: fontSize(0.9),
                }}>
                {isFinished
                  ? `${total}/${total}`
                  : `${Math.min(index + 1, total)}/${total}`}
              </Typography>
            )}
          </Box>

          {quizMetadata?.summary && !loading && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{
                mb: `${12 * fontScale}px`,
                flexShrink: 0,
                fontSize: fontSize(0.9),
              }}>
              {quizMetadata.summary}
            </Typography>
          )}

          {loading ? (
            <Box
              sx={{
                textAlign: "center",
                my: `${32 * fontScale}px`,
                flexShrink: 0,
              }}>
              <CircularProgress size={24 * fontScale} />
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ mt: `${8 * fontScale}px`, fontSize: fontSize(0.9) }}>
                Generating questions...
              </Typography>
            </Box>
          ) : isFinished ? (
            /* Score screen */
            <Box
              key={`score-${questions[0]?.id ?? "score"}`}
              sx={{
                animation: "fadeSlideIn 0.25s ease",
                "@keyframes fadeSlideIn": {
                  from: { opacity: 0, transform: "translateY(10px)" },
                  to: { opacity: 1, transform: "none" },
                },
                textAlign: "center",
              }}>
              <Typography
                variant="h5"
                sx={{
                  fontWeight: 700,
                  mb: `${4 * fontScale}px`,
                  fontSize: fontSize(1.5),
                }}>
                🏆 Quiz complete
              </Typography>
              <Typography
                variant="h6"
                sx={{
                  color: "text.secondary",
                  fontWeight: 700,
                  mb: `${16 * fontScale}px`,
                  lineHeight: 1.3,
                  fontSize: fontSize(1.2),
                }}>
                Score: {correctCount} / {total}
                <Typography
                  component="span"
                  variant="body2"
                  color="text.secondary"
                  sx={{ fontSize: fontSize(0.9) }}>
                  {"  "}({Math.round((correctCount / Math.max(total, 1)) * 100)}
                  %)
                </Typography>
              </Typography>
              <Box
                sx={{
                  maxHeight: "50%",
                  overflowY: "auto",
                  textAlign: "left",
                  pr: `${4 * fontScale}px`,
                }}>
                {questions.map((q, i) => {
                  const a = answers[i]
                  const isRight =
                    a !== null && a !== undefined && a === q.correctIndex
                  return (
                    <Box
                      key={q.id}
                      sx={{
                        display: "flex",
                        gap: `${12 * fontScale}px`,
                        alignItems: "flex-start",
                        p: `${10 * fontScale}px`,
                        mb: `${8 * fontScale}px`,
                        borderRadius: 1,
                        backgroundColor: isRight
                          ? "#ecfdf5"
                          : a === null || a === undefined
                            ? "#fffbeb"
                            : "#fef2f2",
                      }}>
                      <Typography
                        component="span"
                        sx={{
                          fontWeight: 800,
                          fontSize: fontSize(),
                          lineHeight: 1.4,
                        }}>
                        {isRight
                          ? "✓"
                          : a === null || a === undefined
                            ? "⏭️"
                            : "✗"}
                      </Typography>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography
                          variant="body2"
                          noWrap
                          sx={{ fontSize: fontSize(0.9) }}>
                          {q.text}
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ fontSize: fontSize(0.75) }}>
                          {isRight
                            ? "Correct"
                            : a === null || a === undefined
                              ? "Skipped"
                              : "Wrong"}
                        </Typography>
                      </Box>
                    </Box>
                  )
                })}
              </Box>
              <Box
                sx={{
                  display: "flex",
                  gap: `${8 * fontScale}px`,
                  justifyContent: "center",
                  mt: `${16 * fontScale}px`,
                  flexShrink: 0,
                }}>
                <Button
                  variant="contained"
                  size="small"
                  onClick={handleRestart}
                  sx={buttonSx}>
                  Restart
                </Button>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={handleClose}
                  sx={buttonSx}>
                  Close
                </Button>
              </Box>
            </Box>
          ) : question ? (
            <Fade
              in
              timeout={250}
              key={`q-${index}-${questions[0]?.id ?? "q"}`}>
              <Box
                sx={{
                  animation: "none",
                  maxHeight: "100%",
                  display: "flex",
                  flexDirection: "column",
                  overflow: "auto",
                  py: `${4 * fontScale}px`,
                }}>
                <Typography
                  variant="body1"
                  sx={{
                    fontWeight: 700,
                    mb: `${16 * fontScale}px`,
                    lineHeight: 1.45,
                    fontSize: fontSize(1.1),
                  }}>
                  {question?.text}
                </Typography>
                <Box
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    gap: `${8 * fontScale}px`,
                  }}>
                  {question?.options.map((opt, i) => {
                    const isSelected = answers[index] === i
                    const isCorrect = i === question.correctIndex
                    const wrong = answered && !isCorrect && isSelected

                    const borderColor =
                      answered && isCorrect
                        ? "#16a34a"
                        : wrong
                          ? "#dc2626"
                          : "#d1d5db"
                    const bgColor =
                      answered && isCorrect
                        ? "#dcfce7"
                        : wrong
                          ? "#fee2e2"
                          : "#fafafa"

                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => handleSelect(i)}
                        disabled={answered}
                        aria-pressed={isSelected}
                        style={{
                          display: "block",
                          width: "100%",
                          textAlign: "left",
                          padding: `${9 * fontScale}px ${12 * fontScale}px`,
                          borderRadius: 8 * fontScale,
                          border: `${Math.max(1, 2 * fontScale)}px solid ${borderColor}`,
                          backgroundColor: bgColor,
                          color: "#111827",
                          fontSize: fontSize(0.95),
                          fontWeight: 500,
                          cursor: answered ? "default" : "pointer",
                          transition:
                            "background-color 0.15s ease, border-color 0.15s ease",
                        }}>
                        {(answered && isCorrect) ||
                        (answered && isSelected && !isCorrect)
                          ? isCorrect
                            ? "✓ "
                            : "✗ "
                          : ""}
                        {opt}
                      </button>
                    )
                  })}
                </Box>

                {answered && answers[index] === question.correctIndex ? (
                  <Typography
                    sx={{
                      color: "#15803d",
                      fontWeight: 700,
                      mt: `${12 * fontScale}px`,
                      flexShrink: 0,
                      fontSize: fontSize(),
                    }}>
                    ✓ Correct!
                  </Typography>
                ) : answered &&
                  answers[index] !== null &&
                  answers[index] !== undefined ? (
                  <Typography
                    sx={{
                      color: "#b91c1c",
                      fontWeight: 700,
                      mt: `${12 * fontScale}px`,
                      flexShrink: 0,
                      fontSize: fontSize(),
                    }}>
                    ✗ Not quite — the correct answer is highlighted.
                  </Typography>
                ) : null}

                {question.evidence && answered &&
                  answers[index] !== null &&
                  answers[index] !== undefined &&
                  answers[index] !== question.correctIndex && (
                    <Box
                      sx={{
                        mt: `${12 * fontScale}px`,
                        p: `${12 * fontScale}px`,
                        borderLeft: `${Math.max(2, 5 * fontScale)}px solid #f59e0b`,
                        backgroundColor: "#fef3c7",
                        borderRadius: 1,
                        flexShrink: 0,
                      }}>
                      <Typography
                        variant="caption"
                        sx={{
                          display: "block",
                          color: "#92400e",
                          fontWeight: 700,
                          letterSpacing: "0.06em",
                          textTransform: "uppercase",
                          mb: `${4 * fontScale}px`,
                          fontSize: fontSize(0.75),
                        }}>
                        What the video said
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{
                          color: "#78350f",
                          fontStyle: "italic",
                          lineHeight: 1.4,
                          fontSize: fontSize(0.9),
                        }}>
                        “{question.evidence}”
                      </Typography>
                    </Box>
                  )}

                <Box
                  sx={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    mt: `${16 * fontScale}px`,
                    flexShrink: 0,
                  }}>
                  <Button
                    variant="text"
                    size="small"
                    color="inherit"
                    onClick={handleClose}
                    sx={buttonSx}>
                    Close
                  </Button>
                  {!answered ? (
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={handleSkip}
                      sx={buttonSx}>
                      Skip →
                    </Button>
                  ) : (
                    <Button
                      size="small"
                      variant="contained"
                      onClick={handleNext}
                      sx={buttonSx}>
                      {isLast ? "See score" : "Next →"}
                    </Button>
                  )}
                </Box>
              </Box>
            </Fade>
          ) : null}
        </Paper>
      </OverlayErrorBoundary>
    </Box>,
    playerEl,
  )
}
export default Overlay
