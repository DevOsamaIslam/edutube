import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Button,
  IconButton,
  Chip,
  CircularProgress,
  LinearProgress,
  Paper,
  Typography,
  Alert,
  FormControl,
  Select,
  MenuItem,
  TextField,
  InputAdornment,
  createTheme,
  ThemeProvider,
  CssBaseline,
} from '@mui/material';
import { AIRuntime, formatMB, type BackendModeChoice } from './ai-runtime';
import { detectWebGPU, getModelDef, modelsForMode, defaultModelForMode } from './backends/registry';
import type { BackendMode } from './backends/types';
import PreferencesPanel from '../components/PreferencesPanel';
import { translate, type InterfaceKey } from '../i18n';
import { updatePreferences, type AiMode, type LanguageCode, type Preferences } from '../services/PreferencesService';


interface DisplayMessage {
  role: 'user' | 'assistant';
  content: string;
}

type Phase = 'detecting' | 'unloaded' | 'loading' | 'loaded' | 'error';

async function getModelCacheStatus(modelId: string): Promise<{ cached: boolean; bytes: number }> {
  try {
    const keys = await caches.keys();
    let bytes = 0;
    for (const key of keys) {
      const cache = await caches.open(key);
      const requests = await cache.keys();
      for (const req of requests) {
        if (req.url.includes(modelId)) {
          const res = await cache.match(req);
          if (res) {
            const buf = await res.arrayBuffer();
            bytes += buf.byteLength;
          }
        }
      }
    }
    return { cached: bytes > 0, bytes };
  } catch {
    return { cached: false, bytes: 0 };
  }
}

async function deleteModelCache(modelId: string): Promise<number> {
  const keys = await caches.keys();
  let deleted = 0;
  for (const key of keys) {
    const cache = await caches.open(key);
    const requests = await cache.keys();
    for (const req of requests) {
      if (req.url.includes(modelId)) {
        if (await cache.delete(req)) deleted++;
      }
    }
    if ((await cache.keys()).length === 0) {
      await caches.delete(key);
    }
  }
  return deleted;
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('unloaded');
  const [modeChoice, setModeChoice] = useState<BackendModeChoice>('auto');
  const [gpuInfo, setGpuInfo] = useState<{ supported: boolean; error?: string } | null>(null);
  const [modelId, setModelId] = useState<string>(defaultModelForMode('cpu'));
  const [loadedMode, setLoadedMode] = useState<BackendMode | null>(null);
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [cacheState, setCacheState] = useState<{ cached: boolean; bytes: number }>({ cached: false, bytes: 0 });
  const [isDeleting, setIsDeleting] = useState(false);
  const [interfaceLanguage, setInterfaceLanguage] = useState<LanguageCode>('en');
  const [aiMode, setAiMode] = useState<AiMode>('remote');
  const [darkMode, setDarkMode] = useState(false);
  const [themeSaving, setThemeSaving] = useState(false);
  const [themeError, setThemeError] = useState('');
  const theme = useMemo(
    () => createTheme({
      palette: {
        mode: darkMode ? 'dark' : 'light',
        primary: {
          main: darkMode ? '#a496d1' : '#6a25fa',
          light: '#a496d1',
          dark: '#591199',
          contrastText: darkMode ? '#140779' : '#fff',
        },
        secondary: {
          main: darkMode ? '#f14254' : '#c30324',
          light: '#f14254',
          dark: '#8b108b',
          contrastText: darkMode ? '#140779' : '#fff',
        },
        error: { main: darkMode ? '#f14254' : '#c30324' },
        info: {
          main: darkMode ? '#a496d1' : '#6a25fa',
          contrastText: darkMode ? '#140779' : '#fff',
        },
        success: {
          main: darkMode ? '#a496d1' : '#6a25fa',
          contrastText: darkMode ? '#140779' : '#fff',
        },
        warning: { main: '#f9a825' },
        background: {
          default: darkMode ? '#140779' : '#f7f5ff',
          paper: darkMode ? '#241057' : '#fff',
        },
        text: {
          primary: darkMode ? '#f2f2fd' : '#140779',
          secondary: darkMode ? '#a496d1' : '#6a25fa',
        },
        divider: darkMode ? '#591199' : '#e7e7fc',
      },
    }),
    [darkMode],
  );

  const handlePreferencesChange = useCallback((preferences: Preferences) => {
    setInterfaceLanguage(preferences.interfaceLanguage);
    setAiMode(preferences.aiMode);
    setDarkMode(preferences.darkMode);
  }, []);

  const toggleDarkMode = useCallback(async () => {
    if (themeSaving) return;
    setThemeSaving(true);
    setThemeError('');
    try {
      const next = await updatePreferences({ darkMode: !darkMode });
      handlePreferencesChange(next);
    } catch {
      setThemeError('Could not save dark mode setting.');
    } finally {
      setThemeSaving(false);
    }
  }, [darkMode, handlePreferencesChange, themeSaving]);

  const t = (key: InterfaceKey) => translate(interfaceLanguage, key);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light';
  }, [darkMode]);

  const runtimeRef = useRef<AIRuntime | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Local inference is initialized only when local mode is selected.
  useEffect(() => {
    if (aiMode === 'remote') {
      runtimeRef.current?.terminate();
      runtimeRef.current = null;
      setLoadedMode(null);
      setPhase('unloaded');
      setErrorMessage(null);
      setMessages([]);
      return;
    }
    runtimeRef.current = new AIRuntime();
    return () => {
      runtimeRef.current?.terminate();
      runtimeRef.current = null;
    };
  }, [aiMode]);

  // GPU detection is a local-mode concern; remote mode never probes it.
  useEffect(() => {
    if (aiMode === 'remote') {
      setGpuInfo(null);
      setPhase('unloaded');
      return;
    }
    let cancelled = false;
    setPhase('detecting');
    void detectWebGPU().then((info) => {
      if (cancelled) return;
      setGpuInfo({ supported: info.supported, error: info.error });
      setPhase('unloaded');
    }).catch((error) => {
      if (cancelled) return;
      setGpuInfo({ supported: false, error: error instanceof Error ? error.message : String(error) });
      setPhase('unloaded');
    });
    return () => {
      cancelled = true;
    };
  }, [aiMode]);

  // The popup opens this page with #settings. The section is mounted after
  // the initial HTML, so scroll once React has rendered it (and after detection).
  useEffect(() => {
    const sectionId = window.location.hash.slice(1);
    if (sectionId === 'settings' || sectionId === 'preferences' || sectionId === 'credits') {
      document.getElementById(sectionId)?.scrollIntoView();
    }
  }, [phase]);

  // Selected model catalog changes based on mode choice
  const effectiveMode: BackendMode = modeChoice === 'auto' ? (gpuInfo?.supported ? 'gpu' : 'cpu') : modeChoice;
  const modelChoices = modelsForMode(effectiveMode);

  // When the model choice changes due to a mode change, reset the model to the mode default
  useEffect(() => {
    if (aiMode === 'remote') return;
    if (!modelChoices.find((m) => m.id === modelId)) {
      setModelId(defaultModelForMode(effectiveMode));
    }
  }, [aiMode, effectiveMode, modelId, modelChoices]);

  // Refresh the cached-model indicator when the model changes
  useEffect(() => {
    if (aiMode === 'remote') return;
    let cancelled = false;
    void getModelCacheStatus(modelId).then((state) => {
      if (!cancelled) setCacheState(state);
    });
    return () => {
      cancelled = true;
    };
  }, [aiMode, modelId]);

  // Auto-scroll chat
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, isGenerating]);

  const selectedLabel = getModelDef(effectiveMode, modelId) ?? getModelDef('cpu', modelId);

  const loadModel = useCallback(async () => {
    if (aiMode === 'remote' || !runtimeRef.current) return;
    setErrorMessage(null);
    setPhase('loading');
    setProgress(0);
    setProgressText('Starting…');

    runtimeRef.current.setProgressListener((p, text) => {
      setProgress(p);
      setProgressText(text || '');
    });

    try {
      const result = await runtimeRef.current.load(modeChoice, modelId);
      setLoadedMode(result.mode);
      setPhase('loaded');
      setProgress(1);
      setProgressText(result.mode === 'gpu' ? 'Model ready (GPU)' : 'Model ready (CPU)');
      setCacheState(await getModelCacheStatus(modelId));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setPhase('error');
      setErrorMessage(message);
      setLoadedMode(null);
    } finally {
      runtimeRef.current.setProgressListener(null);
    }
  }, [aiMode, modeChoice, modelId]);

  const unloadModel = useCallback(async () => {
    if (aiMode === 'remote') return;
    await runtimeRef.current?.unload();
    setLoadedMode(null);
    setMessages([]);
    setPhase('unloaded');
    setProgress(0);
    setProgressText('');
  }, [aiMode]);


  const deleteModel = useCallback(async () => {
    if (aiMode === 'remote') return;
    setIsDeleting(true);
    setErrorMessage(null);
    try {
      await unloadModel();
      const deleted = await deleteModelCache(modelId);
      setCacheState({ cached: false, bytes: 0 });
      if (deleted === 0) setErrorMessage('No cached artifacts were found to delete.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDeleting(false);
    }
  }, [aiMode, modelId, unloadModel]);

  const sendMessage = useCallback(async () => {
    const text = input.trim();
    if (!text || isGenerating || !runtimeRef.current || phase !== 'loaded') return;

    setInput('');
    setIsGenerating(true);
    setErrorMessage(null);

    const nextMessages: DisplayMessage[] = [...messages, { role: 'user', content: text }];
    setMessages([...nextMessages, { role: 'assistant', content: '' }]);

    try {
      const chatMessages = [
        { role: 'system' as const, content: 'You are a helpful, concise assistant that explains concepts clearly.' },
        ...nextMessages.map((m) => ({ role: m.role, content: m.content })),
      ];
      const fullText = await runtimeRef.current.generate(
        chatMessages,
        (token) => {
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            next[next.length - 1] = { role: 'assistant', content: last.content + token };
            return next;
          });
        },
        { maxTokens: 512 },
      );
      if (!fullText) {
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          next[next.length - 1] = { role: 'assistant', content: last.content + '(no response)' };
          return next;
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setErrorMessage(message);
      setMessages((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        next[next.length - 1] = { role: 'assistant', content: last.content + (last.content ? '\n\n' : '') + '⚠ ' + message };
        return next;
      });
    } finally {
      setIsGenerating(false);
    }
  }, [input, isGenerating, phase, messages]);

  const isLoading = phase === 'loading';
  const isLoaded = phase === 'loaded';

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      {/* Header */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 3, py: 2, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper', flexWrap: 'wrap' }}>
        <Box
          component="img"
          src="/assets/logo.png"
          alt="Youtube Educator logo"
          sx={{ width: 40, height: 40, objectFit: 'contain', flexShrink: 0 }}
        />
        <Typography variant="h6" sx={{ fontWeight: 700, color: 'secondary.main' }}>{t('title')} — AI assistant</Typography>
        {aiMode === 'local' ? (
          <Chip
            size="small"
            label={loadedMode ? `${loadedMode.toUpperCase()} active` : gpuInfo?.supported ? 'GPU detected' : 'CPU mode'}
            color={loadedMode === 'gpu' ? 'success' : loadedMode === 'cpu' ? 'info' : gpuInfo?.supported ? 'success' : 'default'}
            variant="outlined"
          />
        ) : (
          <Chip size="small" label="Remote" color="info" variant="outlined" />
        )}
        <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
          {aiMode === 'local' ? 'Runs locally — nothing is sent anywhere' : 'Remote AI — uses your registered API key'}
        </Typography>
        <IconButton
          size="small"
          aria-label={darkMode ? 'Light mode' : 'Dark mode'}
          title={darkMode ? 'Light mode' : 'Dark mode'}
          aria-pressed={darkMode}
          disabled={themeSaving}
          onClick={() => void toggleDarkMode()}
          sx={{ color: 'secondary.main', border: '1px solid', borderColor: 'divider', flexShrink: 0 }}
        >
          {darkMode ? (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
            </svg>
          )}
        </IconButton>
      </Box>

      {themeError && (
        <Box sx={{ px: 3, pt: 2 }}>
          <Alert severity="error">{themeError}</Alert>
        </Box>
      )}

      <Box sx={{ px: 3, pt: 3 }}>
        <PreferencesPanel onPreferencesChange={handlePreferencesChange} />
      </Box>

      <Box sx={{ flex: 1, display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 2, p: 3, minHeight: 0, overflow: 'auto' }}>
        {/* Local model panel is never rendered in remote mode. */}
        {aiMode === 'local' && (
        <Paper sx={{ p: 2.5, flex: { md: '0 0 360px' }, display: 'flex', flexDirection: 'column', gap: 2, alignSelf: 'flex-start' }}>
          <Typography variant="h6">Execution</Typography>

          {phase === 'detecting' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <CircularProgress size={20} />
              <Typography variant="body2" color="text.secondary">Checking GPU support…</Typography>
            </Box>
          )}

          {/* Mode selector */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <FormControl size="small" sx={{ minWidth: 180 }}>
              <Select
                value={modeChoice}
                onChange={(e) => setModeChoice(e.target.value as BackendModeChoice)}
              >
                <MenuItem value="auto">Auto (GPU first, CPU fallback)</MenuItem>
                <MenuItem value="gpu">GPU only (WebLLM)</MenuItem>
                <MenuItem value="cpu">CPU only (Transformers.js)</MenuItem>
              </Select>
            </FormControl>
          </Box>

          {gpuInfo && (
            <Typography variant="caption" color={gpuInfo.supported ? 'success.main' : 'warning.main'}>
              {gpuInfo.supported
                ? 'WebGPU adapter available'
                : `WebGPU unavailable — ${gpuInfo.error ?? 'adapter unavailable'}; CPU backend will be used`}
            </Typography>
          )}

          <Typography variant="h6" sx={{ mt: 1 }}>Model</Typography>
          <FormControl fullWidth size="small">
            <Select value={modelId} onChange={(e) => setModelId(e.target.value)}>
              {modelChoices.map((m) => (
                <MenuItem key={m.id} value={m.id}>
                  {m.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {selectedLabel && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>{selectedLabel.name}</Typography>
              <Typography variant="caption" color="text.secondary">{selectedLabel.description}</Typography>
              <Typography variant="caption">
                ~{formatMB(selectedLabel.approxDownloadMB)} download
                {typeof selectedLabel.vramMB === 'number' ? ` · ~${formatMB(selectedLabel.vramMB)} VRAM` : ''}
                {' · '}{selectedLabel.context} context
              </Typography>
              {cacheState.cached && (
                <Typography variant="caption" color="success.main">
                  ✓ Cached on this browser (~{formatMB(cacheState.bytes)})
                </Typography>
              )}
            </Box>
          )}

          {isLoading ? (
            <Box sx={{ display: 'flex', gap: 1, flexDirection: 'column' }}>
              <LinearProgress variant="determinate" value={progress * 100} sx={{ width: '100%' }} />
              <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'stretch' }}>
                {progressText || 'Loading model…'}
              </Typography>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Button variant="contained" onClick={loadModel} disabled={phase === 'detecting'}>
                {isLoaded ? 'Reload model' : cacheState.cached ? 'Load cached model' : 'Download & load'}
              </Button>
              {isLoaded && (
                <Button variant="outlined" size="small" onClick={unloadModel}>
                  Unload model
                </Button>
              )}
              <Button
                variant="text"
                size="small"
                color="error"
                onClick={deleteModel}
                disabled={isDeleting || isLoading || !cacheState.cached}
                sx={{ justifyContent: 'flex-start' }}
              >
                {isDeleting ? 'Deleting…' : 'Delete cached model'}
              </Button>
            </Box>
          )}

          {isLoaded && (
            <Chip size="small" label={`Model loaded · ${loadedMode?.toUpperCase()}`} color={loadedMode === 'gpu' ? 'success' : 'info'} variant="outlined" sx={{ alignSelf: 'flex-start' }} />
          )}
          {phase === 'error' && errorMessage && (
            <Alert severity="error" sx={{ fontSize: 13 }}>{errorMessage}</Alert>
          )}
        </Paper>
        )}

        {/* Chat is available only in local mode. */}
        {aiMode === 'local' && (
        <Paper
          aria-label="Local AI chat"
          sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
        >
          <Typography variant="subtitle1" sx={{ px: 3, pt: 2, fontWeight: 700 }}>
            Local AI chat
          </Typography>
          <Box ref={listRef} sx={{ flex: 1, overflowY: 'auto', px: 3, py: 2, display: 'flex', flexDirection: 'column', gap: 2, minHeight: 0 }}>
            {messages.length === 0 && (
              <Typography color="text.secondary" variant="body2" sx={{ textAlign: 'center', mt: 6 }}>
                {isLoaded
                  ? 'Model is ready. Send a message…'
                  : 'Pick a model and load it — the chat will appear here.'}
              </Typography>
            )}
            {messages.map((msg, i) => (
              <Box key={i} sx={{ display: 'flex', justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start' }}>
                <Box
                  sx={{
                    maxWidth: '85%',
                    p: 1.5,
                    borderRadius: 2,
                    backgroundColor: msg.role === 'user' ? 'primary.main' : 'action.hover',
                    color: msg.role === 'user' ? 'primary.contrastText' : 'text.primary',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    fontSize: 14,
                    lineHeight: 1.5,
                  }}
                >
                  {msg.content}
                </Box>
              </Box>
            ))}
            {isGenerating && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}>
                <CircularProgress size={16} />
                <Typography variant="caption">Generating…</Typography>
              </Box>
            )}
          </Box>
          <Box component="form" onSubmit={(e) => { e.preventDefault(); void sendMessage(); }} sx={{ display: 'flex', gap: 1, p: 2, borderTop: '1px solid', borderColor: 'divider' }}>
            <TextField
              fullWidth
              size="small"
              placeholder={isLoaded ? 'Ask something…' : 'Load the model first'}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!isLoaded || isGenerating}
              variant="outlined"
              slotProps={{ input: { endAdornment: isGenerating ? <InputAdornment position="end"><CircularProgress size={16} /></InputAdornment> : undefined } }}
            />
            <Button variant="contained" type="submit" disabled={!input.trim() || isGenerating || !isLoaded}>
              Send
            </Button>
          </Box>
        </Paper>
        )}
      </Box>

      {phase === 'error' && errorMessage && (
        <Box sx={{ px: 3, py: 1.5, borderTop: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
          <Alert severity="error" sx={{ fontSize: 13 }}>{errorMessage}</Alert>
        </Box>
      )}
      </Box>
    </ThemeProvider>
  );
}
