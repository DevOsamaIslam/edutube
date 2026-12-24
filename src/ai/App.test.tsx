import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import App from './App';

const mocks = vi.hoisted(() => ({
  detectWebGPU: vi.fn(),
  runtimeConstruct: vi.fn(),
  runtimeTerminate: vi.fn(),
  updatePreferences: vi.fn(),
}));

vi.mock('./backends/registry', () => ({
  detectWebGPU: mocks.detectWebGPU,
  getModelDef: vi.fn(() => ({
    id: 'test-model', name: 'Test model', description: 'Test', approxDownloadMB: 1, vramMB: '—', context: '4K',
  })),
  modelsForMode: vi.fn(() => [{
    id: 'test-model', name: 'Test model', description: 'Test', approxDownloadMB: 1, vramMB: '—', context: '4K',
  }]),
  defaultModelForMode: vi.fn(() => 'test-model'),
}));

vi.mock('./ai-runtime', () => ({
  AIRuntime: class {
    constructor() { mocks.runtimeConstruct(); }
    terminate = mocks.runtimeTerminate;
    setProgressListener = vi.fn();
    load = vi.fn();
    generate = vi.fn();
    unload = vi.fn();
  },
  formatMB: (value: number | string) => String(value),
}));

vi.mock('../services/PreferencesService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/PreferencesService')>();
  return { ...actual, updatePreferences: mocks.updatePreferences };
});

vi.mock('../components/PreferencesPanel', () => ({
  default: ({ onPreferencesChange }: {
    onPreferencesChange?: (preferences: {
      quizLanguage: 'en'; interfaceLanguage: 'en'; aiMode: 'local' | 'remote'; darkMode: boolean; apiKey: string;
    }) => void;
  }) => (
    <div>
      <button onClick={() => onPreferencesChange?.({
        quizLanguage: 'en', interfaceLanguage: 'en', aiMode: 'local', darkMode: false, apiKey: '',
      })}>Choose local</button>
      <button onClick={() => onPreferencesChange?.({
        quizLanguage: 'en', interfaceLanguage: 'en', aiMode: 'remote', darkMode: false, apiKey: 'key',
      })}>Choose remote</button>
    </div>
  ),
}));

const cachesKeys = vi.fn();

beforeEach(() => {
  mocks.detectWebGPU.mockReset().mockResolvedValue({ supported: false });
  mocks.runtimeConstruct.mockClear();
  mocks.runtimeTerminate.mockClear();
  mocks.updatePreferences.mockReset().mockImplementation(async (update: { darkMode?: boolean }) => ({
    quizLanguage: 'en', interfaceLanguage: 'en', aiMode: 'remote', darkMode: update.darkMode ?? false, apiKey: 'key',
  }));
  cachesKeys.mockClear();
  document.documentElement.dataset.theme = 'light';
  document.documentElement.style.colorScheme = 'light';
  vi.stubGlobal('caches', { keys: cachesKeys });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AI mode interface', () => {
  it('hides chat and local inference in remote mode', async () => {
    render(<App />);

    expect(await screen.findByText('Choose local')).toBeInTheDocument();
    expect(screen.getByText('Remote')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Youtube Educator logo' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('Local AI chat')).not.toBeInTheDocument();
    expect(screen.queryByText('Execution')).not.toBeInTheDocument();
    expect(mocks.detectWebGPU).not.toHaveBeenCalled();
    expect(mocks.runtimeConstruct).not.toHaveBeenCalled();
    expect(cachesKeys).not.toHaveBeenCalled();
  });

  it('switches between local and remote AI using the preference toggle', async () => {
    render(<App />);
    fireEvent.click(await screen.findByText('Choose local'));

    expect(await screen.findByText('Execution')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    expect(screen.getByText('Local AI chat')).toBeInTheDocument();
    await waitFor(() => expect(mocks.detectWebGPU).toHaveBeenCalled());
    expect(mocks.runtimeConstruct).toHaveBeenCalled();

    fireEvent.click(screen.getByText('Choose remote'));
    await waitFor(() => expect(screen.queryByText('Execution')).not.toBeInTheDocument());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('Local AI chat')).not.toBeInTheDocument();
    expect(screen.getByText('Remote')).toBeInTheDocument();
    expect(mocks.runtimeTerminate).toHaveBeenCalled();
  });

  it('keeps settings visible while GPU detection is pending', async () => {
    let finishDetection!: (value: { supported: boolean }) => void;
    mocks.detectWebGPU.mockReturnValue(new Promise((resolve) => {
      finishDetection = resolve;
    }));
    render(<App />);
    fireEvent.click(await screen.findByText('Choose local'));

    expect(await screen.findByText('Checking GPU support…')).toBeInTheDocument();
    expect(screen.getByText('Choose remote')).toBeInTheDocument();

    finishDetection({ supported: false });
    await waitFor(() => expect(screen.queryByText('Checking GPU support…')).not.toBeInTheDocument());
  });

  it('applies dark mode from the header icon without changing the selected AI mode', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dark mode' }));

    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(mocks.updatePreferences).toHaveBeenCalledWith({ darkMode: true });
    expect(screen.getByRole('button', { name: 'Light mode' })).toBeInTheDocument();
    expect(screen.getByText('Remote')).toBeInTheDocument();
    expect(screen.queryByText('Execution')).not.toBeInTheDocument();
  });
});
