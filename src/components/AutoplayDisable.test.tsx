import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { AutoplayDisable } from './AutoplayDisable';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.body.innerHTML = '';
});

afterEach(() => {
  localStorage.clear();
});

describe('AutoplayDisable', () => {
  it('should render without crashing', () => {
    render(<AutoplayDisable />);
    expect(screen.queryByText(/autoplay/i)).toBeNull();
  });

  it('should click the autoplay toggle when autoplay is on and persist the preference', () => {
    // Mimic the live YouTube player DOM
    document.body.innerHTML = `
      <button class="ytp-button ytp-autonav-toggle" aria-label="Autoplay is on">
        <div class="ytp-autonav-toggle-button-container">
          <div class="ytp-autonav-toggle-button" aria-checked="true"></div>
        </div>
      </button>
    `;
    const button = document.querySelector('button.ytp-autonav-toggle') as HTMLButtonElement;
    const clickSpy = vi.spyOn(button, 'click').mockImplementation(() => {});

    render(<AutoplayDisable />);

    return new Promise((resolve) => {
      // Throttle-safe: first run after 1500ms timer, then re-check via observer
      setTimeout(() => {
        expect(clickSpy).toHaveBeenCalled();
        const stored = localStorage.getItem('edutube_autoplay_pref');
        expect(stored).not.toBeNull();
        if (stored) {
          const parsed = JSON.parse(stored);
          expect(parsed.autoplayDisabled).toBe(true);
        }
        resolve(undefined);
      }, 2500);
    });
  });

  it('should not click the autoplay toggle when autoplay is already off', () => {
    document.body.innerHTML = `
      <button class="ytp-button ytp-autonav-toggle" aria-label="Autoplay is off">
        <div class="ytp-autonav-toggle-button-container">
          <div class="ytp-autonav-toggle-button" aria-checked="false"></div>
        </div>
      </button>
    `;
    const button = document.querySelector('button.ytp-autonav-toggle') as HTMLButtonElement;
    const clickSpy = vi.spyOn(button, 'click').mockImplementation(() => {});

    render(<AutoplayDisable />);

    return new Promise((resolve) => {
      setTimeout(() => {
        expect(clickSpy).not.toHaveBeenCalled();
        resolve(undefined);
      }, 1000);
    });
  });

  it('should restore preference from localStorage', () => {
    localStorage.setItem('edutube_autoplay_pref', JSON.stringify({ autoplayDisabled: true }));
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

    render(<AutoplayDisable />);

    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Autoplay preference restored'));
    spy.mockRestore();
  });
});
