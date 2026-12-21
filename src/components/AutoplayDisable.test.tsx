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

  it('should persist autoplay preference to localStorage', () => {
    // Create mock autoplay button
    const btn = document.createElement('button');
    btn.setAttribute('aria-label', 'Autoplay is on');
    btn.setAttribute('aria-pressed', 'true');
    document.body.appendChild(btn);

    const clickSpy = vi.spyOn(btn, 'click');

    render(<AutoplayDisable />);

    // Wait for the effect to run (2 second timeout)
    return new Promise((resolve) => {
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

  it('should restore preference from localStorage', () => {
    localStorage.setItem('edutube_autoplay_pref', JSON.stringify({ autoplayDisabled: true }));
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

    render(<AutoplayDisable />);

    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Autoplay preference restored'));
    spy.mockRestore();
  });
});
