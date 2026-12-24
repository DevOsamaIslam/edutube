import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import {
  DEFAULT_PREFERENCES,
  LANGUAGE_OPTIONS,
  getPreferences,
  savePreferences,
  subscribeToPreferences,
  type LanguageCode,
  type Preferences,
} from '../services/PreferencesService';
import { registerExtensionUser } from '../services/InstallationService';
import CreditsPanel from './CreditsPanel';
import { translate, type InterfaceKey } from '../i18n';

interface PreferencesPanelProps {
  onPreferencesChange?: (preferences: Preferences) => void;
}

export function PreferencesPanel({ onPreferencesChange }: PreferencesPanelProps) {
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<'saved' | 'error' | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [keySaving, setKeySaving] = useState(false);
  const [keyMessage, setKeyMessage] = useState<'saved' | 'error' | null>(null);
  const [keyError, setKeyError] = useState('');
  const callbackRef = useRef(onPreferencesChange);
  callbackRef.current = onPreferencesChange;

  const applyPreferences = (next: Preferences) => {
    setPreferences(next);
    setApiKeyInput(next.apiKey);
    document.documentElement.lang = next.interfaceLanguage;
    document.documentElement.dir = next.interfaceLanguage === 'he' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = next.darkMode ? 'dark' : 'light';
    document.documentElement.style.colorScheme = next.darkMode ? 'dark' : 'light';
    callbackRef.current?.(next);
  };

  useEffect(() => {
    let active = true;
    void getPreferences().then((next) => {
      if (active) applyPreferences(next);
    });
    const unsubscribe = subscribeToPreferences((next) => {
      if (active) applyPreferences(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const t = (key: InterfaceKey) => translate(preferences.interfaceLanguage, key);

  const changePreference = async <K extends 'quizLanguage' | 'interfaceLanguage' | 'aiMode' | 'darkMode'>(key: K, value: Preferences[K]) => {
    if (saving) return;
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    setMessage(null);
    setSaving(true);
    try {
      const saved = await savePreferences(next);
      applyPreferences(saved);
      setMessage('saved');
    } catch {
      setPreferences(preferences);
      setMessage('error');
    } finally {
      setSaving(false);
    }
  };

  const saveApiKey = async () => {
    const key = apiKeyInput.trim();
    if (!key || keySaving) {
      if (!key) setKeyMessage('error');
      return;
    }
    setKeySaving(true);
    setKeyMessage(null);
    setKeyError('');
    try {
      const result = await registerExtensionUser(key);
      const saved = await savePreferences({ ...preferences, apiKey: result.apiKey });
      applyPreferences(saved);
      setKeyMessage('saved');
    } catch (error) {
      setKeyMessage('error');
      setKeyError(error instanceof Error ? error.message : 'Could not validate this API key.');
    } finally {
      setKeySaving(false);
    }
  };

  return (
    <Paper
      id="settings"
      component="section"
      aria-labelledby="settings-heading"
      variant="outlined"
      sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}
    >
      <Box>
        <Typography id="settings-heading" variant="h6">{t('preferences')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('preferencesDescription')}</Typography>
      </Box>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
        <FormControl size="small" sx={{ minWidth: 220, flex: 1 }}>
          <InputLabel id="quiz-language-label">{t('quizLanguage')}</InputLabel>
          <Select
            labelId="quiz-language-label"
            label={t('quizLanguage')}
            value={preferences.quizLanguage}
            disabled={saving}
            onChange={(event) => void changePreference('quizLanguage', event.target.value as LanguageCode)}
          >
            {LANGUAGE_OPTIONS.map((language) => (
              <MenuItem key={language.code} value={language.code}>{language.label}</MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 220, flex: 1 }}>
          <InputLabel id="interface-language-label">{t('interfaceLanguage')}</InputLabel>
          <Select
            labelId="interface-language-label"
            label={t('interfaceLanguage')}
            value={preferences.interfaceLanguage}
            disabled={saving}
            onChange={(event) => void changePreference('interfaceLanguage', event.target.value as LanguageCode)}
          >
            {LANGUAGE_OPTIONS.map((language) => (
              <MenuItem key={language.code} value={language.code}>{language.label}</MenuItem>
            ))}
          </Select>
        </FormControl>
      </Box>
      <FormControlLabel
        control={<Switch
          checked={preferences.darkMode}
          disabled={saving}
          onChange={(event) => void changePreference('darkMode', event.target.checked)}
        />}
        label={t('darkMode')}
      />
      <FormControlLabel
        control={<Switch
          checked={preferences.aiMode === 'remote'}
          disabled={saving}
          onChange={(event) => void changePreference('aiMode', event.target.checked ? 'remote' : 'local')}
        />}
        label="Use remote AI (10 quizzes per day)"
      />
      <Typography variant="body2" color="text.secondary">
        {preferences.aiMode === 'local'
          ? 'Local AI runs on this device and does not use the daily remote quota.'
          : 'Remote AI uses your API key and the daily quiz quota.'}
      </Typography>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <TextField
          fullWidth
          size="small"
          label="API key"
          value={apiKeyInput}
          onChange={(event) => setApiKeyInput(event.target.value)}
          disabled={keySaving}
          autoComplete="off"
          sx={{ minWidth: 220, flex: 1 }}
        />
        <Button variant="outlined" onClick={() => void saveApiKey()} disabled={keySaving || !apiKeyInput.trim()}>
          {keySaving ? 'Validating…' : 'Validate & save'}
        </Button>
      </Box>
      {keyMessage && (
        <Alert severity={keyMessage === 'saved' ? 'success' : 'error'}>
          {keyMessage === 'saved' ? 'API key validated and saved.' : keyError || 'Could not validate this API key.'}
        </Alert>
      )}
      {message && (
        <Alert severity={message === 'saved' ? 'success' : 'error'}>
          {message === 'saved' ? t('preferencesSaved') : t('preferencesError')}
        </Alert>
      )}
      <CreditsPanel apiKey={preferences.apiKey} />
    </Paper>
  );
}

export default PreferencesPanel;
