import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import App from './App';

const mocks = vi.hoisted(() => ({
  detectWebGPU: vi.fn(),
  runtimeConstruct: vi.fn(),
  runtimeTerminate: vi.fn(),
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

vi.mock('../components/PreferencesPanel', () => ({
  default: ({ onPreferencesChange }: {
    onPreferencesChange?: (preferences: {
      quizLanguage: 'en'; interfaceLanguage: 'en'; aiMode: 'local' | 'remote'; apiKey: string;
    }) => void;
  }) => (
    <div>
      <button onClick={() => onPreferencesChange?.({
        quizLanguage: 'en', interfaceLanguage: 'en', aiMode: 'local', apiKey: '',
      })}>Choose local</button>
      <button onClick={() => onPreferencesChange?.({
        quizLanguage: 'en', interfaceLanguage: 'en', aiMode: 'remote', apiKey: 'key',
      })}>Choose remote</button>
    </div>
  ),
}));

const cachesKeys = vi.fn();

beforeEach(() => {
  mocks.detectWebGPU.mockReset().mockResolvedValue({ supported: false });
  mocks.runtimeConstruct.mockClear();
  mocks.runtimeTerminate.mockClear();
  cachesKeys.mockClear();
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
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('Local AI chat')).not.toBeInTheDocument();
    expect(screen.queryByText('Execution')).not.toBeInTheDocument();
    expect(screen.queryByText(/GPU|CPU|Download & load|Pick a model|Checking GPU/)).not.toBeInTheDocument();
    expect(mocks.detectWebGPU).not.toHaveBeenCalled();
    expect(mocks.runtimeConstruct).not.toHaveBeenCalled();
    expect(cachesKeys).not.toHaveBeenCalled();
  });

  it('initializes local inference only after switching to local mode', async () => {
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
    expect(mocks.runtimeTerminate).toHaveBeenCalled();
  });

  it('keeps preferences visible while GPU detection is pending', async () => {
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
});
